import os
import unittest
from datetime import date, datetime, timedelta

from routers.dashboard import ZONE, bins, midnight, window
from tests import test_release as release


class DashboardPeriodTests(unittest.TestCase):
    def test_calendar_boundaries_and_adjacent_intervals(self):
        end = date(2024, 5, 31)
        for period, start in (("7", date(2024, 5, 24)), ("30", date(2024, 5, 1)),
                              ("90", date(2024, 2, 29)), ("365", date(2023, 5, 31))):
            previous, current, cutoff = window(period, end)
            self.assertEqual((current, cutoff), (start, end))
            self.assertEqual(current - previous, cutoff - current)
            edges = bins(period, current, cutoff)
            self.assertEqual((edges[0], edges[-1]), (current, cutoff))
            self.assertEqual(edges, sorted(set(edges)))


@unittest.skipUnless(os.environ.get("RUN_RELEASE_TESTS") == "1", "Disposable auditdb required")
class AdminDashboardTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = release.ReleaseTests.asyncSetUp
    cleanup = release.ReleaseTests.cleanup
    request = release.ReleaseTests.request
    item = release.ReleaseTests.item

    async def test_distinct_activity_course_pairs_and_lead_counts(self):
        student = self.users["student"]["id"]
        teacher = self.users["teacher"]["id"]
        today = datetime.now(ZONE).date()
        previous, start, end = window("7", today)
        old = midnight(previous) + timedelta(hours=12)
        current = midnight(start)
        cutoff = midnight(end)
        second = await self.pool.fetchval("INSERT INTO courses(teacher_id,title) VALUES($1,'Other course') RETURNING id", teacher)
        for course, at in [(self.course, old), (self.course, current), (self.course, current),
                           (second, current), (second, cutoff)]:
            item = await self.pool.fetchval("INSERT INTO course_items(course_id,type,title) VALUES($1,'homework','Activity') RETURNING id", course)
            await self.pool.execute("INSERT INTO homework(item_id) VALUES($1)", item)
            await self.pool.execute(
                "INSERT INTO homework_submissions(homework_id,student_id,submitted_at) VALUES($1,$2,$3)", item, student, at,
            )
        await self.pool.executemany(
            """INSERT INTO lead_requests(name,phone,course,status,created_at) VALUES('Example','+77000000000','Математика',$1,$2)""",
            [("closed", current), ("new", cutoff), ("new", old)],
        )
        result = await self.request("GET", "/admin/dashboard/analytics?period=7", "admin")
        self.assertEqual(result.status_code, 200, result.text)
        data = result.json()
        self.assertEqual((data["students"], data["active"], data["previous_active"]), (1, 1, 1))
        self.assertEqual((data["participations"], data["course_count"]), (2, 2))
        self.assertEqual([item["count"] for item in data["courses"]], [1, 1])
        self.assertEqual((data["leads"], data["previous_leads"]), (1, 1))
        self.assertEqual(data["activity"][0]["current"], 1)
        self.assertEqual(data["activity"][0]["previous"], 1)
        for period in ("30", "90", "365"):
            result = await self.request("GET", "/admin/dashboard/analytics?period=" + period, "admin")
            self.assertEqual(result.status_code, 200, result.text)
        queue = (await self.request("GET", "/admin/dashboard/leads", "admin")).json()
        self.assertEqual(queue["new_count"], 2)
        self.assertNotIn("phone", queue["recent"][0])
        self.assertEqual((await self.request("GET", "/admin/dashboard/students", "admin")).json()[0]["course"], "Release course")

    async def test_access_empty_search_and_create(self):
        for path in ("analytics", "leads", "students", "journal", "search?q=student"):
            route = "/admin/dashboard/" + path
            self.assertEqual((await self.client.get(route)).status_code, 401)
            for role in ("student", "teacher"):
                self.assertEqual((await self.request("GET", route, role)).status_code, 403)
        analytics = (await self.request("GET", "/admin/dashboard/analytics", "admin")).json()
        self.assertEqual((analytics["active"], analytics["leads"], analytics["courses"]), (0, 0, []))
        result = (await self.request("GET", "/admin/dashboard/search?q=student", "admin")).json()
        self.assertEqual(result, [{"id": self.users["student"]["id"], "title": "student", "kind": "student"}])
        self.assertEqual((await self.request("GET", "/admin/dashboard/search?q=%25%25", "admin")).json(), [])
        form = {"name": "Example student", "phone": "87001234567", "course": "Математика"}
        self.assertEqual((await self.request("POST", "/admin/leads", "student", json=form)).status_code, 403)
        created = await self.request("POST", "/admin/leads", "admin", json=form)
        self.assertEqual(created.status_code, 200, created.text)
        queue = (await self.request("GET", "/admin/dashboard/leads", "admin")).json()
        self.assertEqual(queue["new_count"], 1)
        self.assertEqual(queue["unread"][0]["id"], created.json()["id"])
