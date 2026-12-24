import asyncio
import io
import os
import unittest
from uuid import uuid4
from zipfile import ZipFile

from tests import test_release as release


@unittest.skipUnless(os.environ.get("RUN_RELEASE_TESTS") == "1", "Disposable auditdb required")
class ConsultationTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = release.ReleaseTests.asyncSetUp
    cleanup = release.ReleaseTests.cleanup
    request = release.ReleaseTests.request

    async def test_quiz_quick_history_permissions_and_export(self):
        endpoint = "/admin/leads"
        await self.pool.execute("INSERT INTO lead_requests(name,phone,course,status) VALUES('Legacy','+77011112233','Физика','closed')")
        attempt = str(uuid4())
        event = dict(attempt_id=attempt, path="quiz", event="consultation_step_2")
        for _ in range(2):
            self.assertEqual((await self.client.post("/leads/events",json=event)).status_code,200)
        form = dict(attempt_id=attempt,source="quiz",name="QA Parent",phone="8 (701) 222-33-44",
                    audience="parent",study_format="undecided",consent=True,utm={"utm_source":"qa"})
        invalid=await self.client.post("/leads/consultation",json=form|{"consent":False})
        self.assertEqual(invalid.status_code,422)
        results=await asyncio.gather(*(self.client.post("/leads/consultation",json=form) for _ in range(3)))
        self.assertEqual([r.status_code for r in results],[200,200,200],[r.text for r in results])
        self.assertEqual(sum(r.json()["created"] for r in results),1)
        lead_id=results[0].json()["id"]
        duplicate=await self.client.post("/leads/consultation",json=form|{"attempt_id":str(uuid4())})
        self.assertEqual(duplicate.status_code,409)
        quick=await self.client.post("/leads/consultation",json=form|{"attempt_id":str(uuid4()),"source":"quick","phone":"+77012223355"})
        self.assertEqual(quick.status_code,200,quick.text)
        self.assertEqual(await self.pool.fetchval("SELECT name FROM lead_requests WHERE id=$1",quick.json()["id"]),"")
        self.assertEqual((await self.client.get(endpoint+"/analytics")).status_code,401)
        for method,path,kwargs in [("POST","/search",{"json":{}}),("POST","/export",{"json":{}}),
                                   ("PATCH",f"/{lead_id}",{"json":{"status":"enrolled"}})]:
            self.assertEqual((await self.request(method,endpoint+path,"student",**kwargs)).status_code,403)
        changed=await self.request("PATCH",f"{endpoint}/{lead_id}","admin",json={"status":"enrolled","manager_comment":"=1+1","assign_self":True})
        self.assertEqual(changed.status_code,200,changed.text)
        details=(await self.request("GET",f"{endpoint}/{lead_id}","admin")).json()
        self.assertEqual(details["lead"]["format_label"],"Әлі шешкен жоқпыз")
        self.assertEqual(details["history"][0]["status"],"enrolled")
        self.assertEqual(details["lead"]["utm"],{"utm_source":"qa"})
        search={"q":"8 (701) 222-33-44","status":"enrolled","audience":"parent"}
        found=await self.request("POST",endpoint+"/search","admin",json=search)
        self.assertEqual(found.status_code,200,found.text)
        self.assertEqual(found.json()["total"],1)
        exported=await self.request("POST",endpoint+"/export","admin",json=search)
        self.assertEqual(exported.status_code,200,exported.text)
        with ZipFile(io.BytesIO(exported.content)) as archive:
            xml=archive.read("xl/worksheets/sheet1.xml").decode()
            self.assertIn("+77012223344",xml)
            self.assertIn("=1+1",xml)
            self.assertNotIn("<f>",xml)
            self.assertNotIn("Legacy",xml)
        stats=await self.request("GET",endpoint+"/analytics","admin")
        self.assertEqual(stats.status_code,200,stats.text)
        payload=stats.json()
        self.assertEqual(payload["counts"]["total"],3)
        self.assertEqual({row["started_path"]:(row["attempts"],row["submitted"]) for row in payload["paths"]},{"quiz":(1,1),"quick":(1,1)})
