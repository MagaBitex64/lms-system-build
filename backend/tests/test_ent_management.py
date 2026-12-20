"""Management workflows with isolated real PostgreSQL and HTTP requests."""
import datetime as dt
import unittest
from io import BytesIO
from zipfile import ZipFile
from tests import test_ent_integration as fixture


class EntManagementTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixture.EntIntegrationTests.asyncSetUp
    cleanup_database = fixture.EntIntegrationTests.cleanup_database
    fill_single_variant = fixture.EntIntegrationTests.fill_single_variant

    async def test_management_schedule_archive_and_export(self):
        response = await self.client.post('/ent-trial/admin/variants', json={
            'title': 'Management fixture', 'exam_mode': 'single', 'single_subject': 'informatics', 'combination': 'infmat',
        })
        self.assertEqual(response.status_code, 200, response.text)
        vid = response.json()['id']
        await self.fill_single_variant(vid, 'informatics')
        copied = await self.client.post(f'/ent-trial/admin/variants/{vid}/duplicate')
        self.assertEqual(copied.status_code, 200, copied.text)
        duplicate_id = copied.json()['id']
        variants = (await self.client.get('/ent-trial/variants')).json()['items']
        self.assertTrue(next(v for v in variants if v['id'] == duplicate_id)['ready'])
        self.assertEqual(next(v for v in variants if v['id'] == duplicate_id)['filled_count'], 40)
        student = self.users['student']
        second_student = await self.conn.fetchval("INSERT INTO users(email,password_hash,full_name,role) VALUES('second@example.invalid','unused','second','student') RETURNING id")
        groups = []
        for index, sid in enumerate((student['id'], second_student)):
            group = await self.conn.fetchval("INSERT INTO groups(code,title,direction,stream) VALUES($1,$1,'','') RETURNING id", f'G{index}')
            await self.conn.execute('INSERT INTO group_students(group_id,student_id) VALUES($1,$2)', group, sid)
            groups.append(group)
        opening = dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=1)
        body = {'variant_id': vid, 'target_type': 'group', 'group_ids': groups, 'opens_at': opening.isoformat()}
        grant = await self.client.post('/ent-trial/admin/accesses', json=body)
        self.assertEqual(grant.status_code, 200, grant.text)
        self.assertEqual(grant.json()['count'], 2)
        aid = grant.json()['id']
        self.assertEqual((await self.client.post('/ent-trial/admin/accesses', json=body)).status_code, 409)
        self.actor = student
        self.assertEqual((await self.client.post(f'/ent-trial/accesses/{aid}/start')).status_code, 403)
        self.assertEqual((await self.client.get('/ent-trial/admin/monitor')).status_code, 403)
        self.assertEqual((await self.client.get('/ent-trial/admin/results-export')).status_code, 403)
        self.actor = self.users['admin']
        await self.conn.execute("UPDATE ent_trial_accesses SET opens_at=now()-interval '1 minute' WHERE id=$1", aid)
        archived = await self.client.patch(f'/ent-trial/admin/variants/{vid}/archive')
        self.assertEqual(archived.status_code, 200, archived.text)
        self.actor = student
        self.assertEqual((await self.client.post(f'/ent-trial/accesses/{aid}/start')).status_code, 409)
        self.actor = self.users['admin']
        self.assertEqual((await self.client.patch(f'/ent-trial/admin/variants/{vid}/archive?archived=false')).status_code, 200)
        self.actor = student
        started = await self.client.post(f'/ent-trial/accesses/{aid}/start')
        self.assertEqual(started.status_code, 200, started.text)
        attempt_id = started.json()['attempt_id']
        activated = await self.client.post(f'/ent-trial/attempts/{attempt_id}/proctor/activate', json={
            'session_id': 'management-fixture', 'camera_active': True, 'screen_active': True, 'fullscreen': True,
        })
        self.assertEqual(activated.status_code, 200, activated.text)
        self.actor = self.users['admin']
        monitor = await self.client.get('/ent-trial/admin/monitor')
        self.assertEqual(monitor.status_code, 200, monitor.text)
        self.assertEqual(monitor.json()['items'][0]['connection'], 'active')
        self.assertNotIn('is_correct', monitor.text)
        self.assertEqual((await self.client.patch(f'/ent-trial/admin/variants/{vid}/archive')).status_code, 409)
        await self.conn.execute("UPDATE ent_trial_attempts SET deadline_at=now()-interval '1 second' WHERE id=$1", attempt_id)
        self.actor = student
        await self.client.get('/ent-trial/my-accesses')
        self.actor = self.users['admin']
        summary = await self.client.get('/ent-trial/admin/results-summary')
        self.assertEqual(summary.status_code, 200, summary.text)
        self.assertEqual(summary.json()['items'][0]['id'], attempt_id)
        self.assertTrue(summary.json()['difficulty'])
        workbook = await self.client.get('/ent-trial/admin/results-export')
        self.assertEqual(workbook.status_code, 200, workbook.text[:100] if workbook.status_code != 200 else '')
        with ZipFile(BytesIO(workbook.content)) as archive:
            self.assertIn(b'Management fixture', archive.read('xl/worksheets/sheet1.xml'))
        before = dict(await self.conn.fetchrow('SELECT * FROM ent_trial_attempts WHERE id=$1', attempt_id))
        self.assertEqual((await self.client.patch(f'/ent-trial/admin/variants/{vid}/archive')).status_code, 200)
        self.assertEqual(before, dict(await self.conn.fetchrow('SELECT * FROM ent_trial_attempts WHERE id=$1', attempt_id)))
