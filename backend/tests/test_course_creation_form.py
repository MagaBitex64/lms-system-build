"""Course creation, instructor selection and announcements."""
import os
import unittest
from tests import test_release as release


@unittest.skipUnless(os.environ.get('RUN_RELEASE_TESTS') == '1', 'Disposable auditdb required')
class CourseCreationFormTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = release.ReleaseTests.asyncSetUp
    cleanup = release.ReleaseTests.cleanup
    request = release.ReleaseTests.request

    async def test_admin_assigns_teacher_and_grade_level(self):
        payload = {'title': 'Информатика — 7-сынып', 'ent_subject': 'informatics',
                   'grade_level': '7', 'teacher_id': self.users['teacher']['id']}
        result = await self.request('POST', '/courses', 'admin', json=payload)
        self.assertEqual(result.status_code, 200, result.text)
        course = result.json()
        self.assertEqual(course['teacher_id'], payload['teacher_id'])
        self.assertEqual(course['grade_level'], '7')
        self.assertFalse(course['is_published'])
        self.assertEqual((await self.request('GET', '/courses/available-teachers', 'admin')).json(),
                         [{'id': payload['teacher_id'], 'full_name': 'teacher'}])
        self.assertEqual((await self.request('GET', '/courses/available-teachers', 'teacher')).status_code, 403)
        self.assertEqual((await self.request('PATCH', f"/courses/{course['id']}/announcement", 'teacher',
                                             json={'announcement': 'Жаңа сабақ'})).status_code, 200)
        detail = await self.request('GET', f"/courses/{course['id']}", 'teacher')
        self.assertEqual(detail.json()['announcement'], 'Жаңа сабақ')
        self.assertEqual(detail.json()['grade_level'], '7')
        self.assertEqual((await self.request('PATCH', f"/courses/{course['id']}/announcement", 'student',
                                             json={'announcement': 'Denied'})).status_code, 403)

    async def test_invalid_teacher_and_grade_rejected(self):
        base = {'title': 'Course', 'ent_subject': 'informatics'}
        for role, extra, expected in [
            ('teacher', {'teacher_id': self.users['admin']['id']}, 403),
            ('admin', {'teacher_id': self.users['student']['id']}, 422),
            ('admin', {'grade_level': '12'}, 422),
            ('admin', {'title': '   '}, 422),
            ('student', {}, 403),
        ]:
            result = await self.request('POST', '/courses', role, json=base | extra)
            self.assertEqual(result.status_code, expected, result.text)
        await self.pool.execute('UPDATE users SET is_blocked=true WHERE id=$1', self.users['teacher']['id'])
        result = await self.request('POST', '/courses', 'admin', json=base | {'teacher_id': self.users['teacher']['id']})
        self.assertEqual(result.status_code, 422)
