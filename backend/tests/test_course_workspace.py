"""Verify the new course workspace operations using disposable fixtures."""
import os
import unittest
from tests import test_release as release


@unittest.skipUnless(os.environ.get('RUN_RELEASE_TESTS') == '1', 'Disposable auditdb required')
class CourseWorkspaceTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = release.ReleaseTests.asyncSetUp
    cleanup = release.ReleaseTests.cleanup
    request = release.ReleaseTests.request

    async def test_settings_preview_archive_and_restore(self):
        cid = self.course
        student_id = self.users['student']['id']
        lesson = await self.request('POST', f'/courses/{cid}/items', 'teacher', json={'type':'lesson','title':'Visible lesson'})
        self.assertEqual(lesson.status_code, 200, lesson.text)
        iid = lesson.json()['id']
        await self.pool.execute('INSERT INTO item_student_access(item_id,student_id) VALUES($1,$2)', iid, student_id)
        settings = {'title':'Updated course','description':'Description','announcement':'Notice','grade_level':'7'}
        self.assertEqual((await self.request('PATCH',f'/courses/{cid}/settings','teacher',json=settings)).status_code,200)
        self.assertEqual((await self.request('PATCH',f'/courses/{cid}/settings','teacher',json=settings|{'teacher_id':self.users['admin']['id']})).status_code,403)
        expected = await self.request('GET',f'/courses/{cid}','student')
        preview = await self.request('GET',f'/courses/{cid}/student-preview/{student_id}','teacher')
        self.assertEqual(preview.status_code,200,preview.text)
        self.assertEqual(preview.json(),expected.json())
        self.assertEqual((await self.request('GET',f'/courses/{cid}/student-preview/{student_id}','student')).status_code,403)
        enrollment = await self.pool.fetchval('SELECT count(*) FROM enrollments WHERE course_id=$1',cid)
        self.assertEqual((await self.request('PATCH',f'/courses/{cid}/archive','teacher',json={'archived':True})).status_code,200)
        self.assertTrue(await self.pool.fetchval('SELECT is_archived FROM courses WHERE id=$1',cid))
        self.assertEqual((await self.request('GET',f'/courses/{cid}','student')).status_code,403)
        self.assertEqual((await self.request('PUT',f'/courses/{cid}','teacher',json={'title':'Updated course','is_published':True})).status_code,409)
        self.assertEqual(await self.pool.fetchval('SELECT count(*) FROM enrollments WHERE course_id=$1',cid),enrollment)
        self.assertEqual(await self.pool.fetchval('SELECT count(*) FROM course_items WHERE course_id=$1',cid),1)
        self.assertEqual((await self.request('PATCH',f'/courses/{cid}/archive','teacher',json={'archived':False})).status_code,200)
        self.assertFalse(await self.pool.fetchval('SELECT is_archived FROM courses WHERE id=$1',cid))
        self.assertFalse(await self.pool.fetchval('SELECT is_published FROM courses WHERE id=$1',cid))

    async def test_duplicate_quiz_content_no_attempts_or_grants(self):
        result = await self.request('POST', f'/courses/{self.course}/items', 'teacher', json={'type':'quiz','title':'Quiz'})
        self.assertEqual(result.status_code,200,result.text)
        iid = result.json()['id']
        question = await self.pool.fetchval("INSERT INTO quiz_questions(quiz_id,type,prompt,points) VALUES($1,'single','2+2?',2) RETURNING id",iid)
        await self.pool.execute("INSERT INTO question_options(question_id,text,is_correct) VALUES($1,'4',true),($1,'5',false)",question)
        await self.pool.execute('INSERT INTO item_student_access(item_id,student_id) VALUES($1,$2)',iid,self.users['student']['id'])
        self.assertEqual((await self.request('POST',f'/courses/items/{iid}/duplicate','student')).status_code,403)
        copied = await self.request('POST',f'/courses/items/{iid}/duplicate','teacher')
        self.assertEqual(copied.status_code,200,copied.text)
        new = copied.json()['id']
        self.assertFalse(await self.pool.fetchval('SELECT is_visible FROM course_items WHERE id=$1',new))
        self.assertEqual(await self.pool.fetchval('SELECT count(*) FROM quiz_questions WHERE quiz_id=$1',new),1)
        self.assertEqual(await self.pool.fetchval('SELECT count(*) FROM question_options o JOIN quiz_questions q ON q.id=o.question_id WHERE q.quiz_id=$1 AND o.is_correct',new),1)
        self.assertEqual(await self.pool.fetchval('SELECT count(*) FROM quiz_attempts WHERE quiz_id=$1',new),0)
        self.assertEqual(await self.pool.fetchval('SELECT count(*) FROM item_student_access WHERE item_id=$1',new),0)
