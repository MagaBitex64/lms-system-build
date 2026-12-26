import json
import os
import unittest
from uuid import uuid4

from scripts.faq_migrations import FAQ_MIGRATIONS, SEED
from tests import test_release as release


@unittest.skipUnless(os.environ.get("RUN_RELEASE_TESTS") == "1", "Disposable auditdb required")
class FAQTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = release.ReleaseTests.asyncSetUp
    cleanup = release.ReleaseTests.cleanup
    request = release.ReleaseTests.request

    endpoint = "/admin/landing/faq"
    public_endpoint = "/public/landing"

    async def read(self):
        return (await self.request("GET", self.endpoint, "admin")).json()

    async def public_faq(self):
        response = await self.client.get(self.public_endpoint)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["cache-control"], "no-store")
        return response.json()["faq"]

    @staticmethod
    def editable(state):
        return {
            "revision": state["revision"],
            "settings": state["settings"].copy(),
            "items": [
                {key: row[key] for key in ("id", "question", "answer", "published")}
                for row in state["items"]
            ],
        }

    async def save(self, state):
        response = await self.request("PUT", self.endpoint, "admin", json=state)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    async def test_preserve_original_content_and_keep_new_topics_private(self):
        seeded = await self.read()
        self.assertEqual(len(seeded["items"]), 9)
        public = await self.public_faq()
        self.assertEqual([(r["question"], r["answer"]) for r in public["items"]],
                         [(q, a) for _, q, a, published in SEED if published])
        self.assertEqual(public["settings"]["default_id"], public["items"][0]["id"])
        self.assertEqual((await self.client.get(self.endpoint)).status_code, 401)
        self.assertEqual((await self.client.put(self.endpoint, json=self.editable(seeded))).status_code, 401)
        for role in ("teacher", "student"):
            self.assertEqual((await self.request("GET", self.endpoint, role)).status_code, 403)
            self.assertEqual((await self.request("PUT", self.endpoint, role, json=self.editable(seeded))).status_code, 403)
        self.assertNotIn("Курстың бағасы қанша?", json.dumps(public, ensure_ascii=False))

    async def test_save_reorder_default_hide_delete_and_rerun_migration(self):
        initial = await self.read()
        request = self.editable(initial)
        row = {"id": str(uuid4()), "question": "  Жаңа сұрақ  ", "answer": "  Жаңа жауап  ", "published": True}
        request["items"].insert(1, row)
        request["items"].reverse()
        request["settings"]["default_id"] = row["id"]
        saved = await self.save(request)
        self.assertEqual(saved, await self.read())
        self.assertEqual([row["position"] for row in saved["items"]], list(range(10)))
        public = await self.public_faq()
        self.assertEqual(public["settings"]["default_id"], row["id"])
        self.assertEqual(public["items"][-2]["question"], "Жаңа сұрақ")

        conflict = await self.request("PUT", self.endpoint, "admin", json=request)
        self.assertEqual(conflict.status_code, 409)
        request = self.editable(saved)
        for item in request["items"]:
            if item["id"] == row["id"]:
                item.update(published=False, answer="Өңделген жауап")
        hidden = await self.save(request)
        public = await self.public_faq()
        self.assertEqual(public["settings"]["default_id"], public["items"][0]["id"])
        self.assertTrue(all(item["id"] != row["id"] for item in public["items"]))
        hidden_item = next(item for item in hidden["items"] if item["id"] == row["id"])
        self.assertEqual(hidden_item["answer"], "Өңделген жауап")
        self.assertEqual(hidden_item["created_at"], saved["items"][-2]["created_at"])
        self.assertNotEqual(hidden_item["updated_at"], saved["items"][-2]["updated_at"])

        request = self.editable(hidden)
        request["items"] = [item for item in request["items"] if item["id"] != public["settings"]["default_id"]]
        deleted = await self.save(request)
        self.assertNotEqual(deleted["settings"]["default_id"], public["settings"]["default_id"])
        async with self.pool.acquire() as conn:
            for migration in FAQ_MIGRATIONS:
                await conn.execute(migration)
        self.assertEqual(await self.read(), deleted)

        request = self.editable(deleted)
        request["settings"]["enabled"] = False
        disabled = await self.save(request)
        self.assertIsNone(await self.public_faq())
        request = self.editable(disabled)
        request["settings"]["enabled"] = True
        request["items"] = []
        empty = await self.save(request)
        self.assertIsNone(empty["settings"]["default_id"])
        self.assertIsNone(await self.public_faq())

    async def test_reject_invalid_payload_without_writing(self):
        initial = await self.read()
        for field, value in (("question", "  "), ("question", "X" * 181), ("answer", "X" * 1201)):
            request = self.editable(initial)
            request["items"][0][field] = value
            result = await self.request("PUT", self.endpoint, "admin", json=request)
            self.assertEqual(result.status_code, 422)
        request = self.editable(initial)
        request["items"].append(request["items"][0])
        result = await self.request("PUT", self.endpoint, "admin", json=request)
        self.assertEqual(result.status_code, 422)
        self.assertEqual(await self.read(), initial)
