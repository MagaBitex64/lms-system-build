"""Ranking modes, filters, privacy and positions on the isolated release database."""
import json
import os
import unittest
from tests import test_release as release
from tests.test_ent_rules import fixture
from routers.ent_trial import make_snapshot


@unittest.skipUnless(os.environ.get('RUN_RELEASE_TESTS') == '1', 'Disposable auditdb required')
class LeaderboardModesTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = release.ReleaseTests.asyncSetUp
    cleanup = release.ReleaseTests.cleanup
    request = release.ReleaseTests.request

    async def test_best_attempts_filters_and_privacy(self):
        student = self.users['student']['id']
        other = await self.pool.fetchval("INSERT INTO users(email,password_hash,full_name,role) VALUES('other@example.com','unused','Other student','student') RETURNING id")
        access = await self.pool.fetchval("INSERT INTO ent_trial_accesses(granted_by_id,combination,target_type) VALUES($1,'infmat','all') RETURNING id", self.users['admin']['id'])
        variant, questions, contexts = fixture()
        snapshot = json.dumps(make_snapshot(variant, questions, contexts))
        async def add(sid, score, math, offset):
            return await self.pool.fetchval("""INSERT INTO ent_trial_attempts(access_id,student_id,combination,snapshot,status,started_at,submitted_at,total_score,scores_by_subject)
                VALUES($1,$2,'infmat',$3::jsonb,'submitted',now()-$6::text::interval,now()-$6::text::interval,$4,$5::jsonb) RETURNING id""", access,sid,snapshot,score,json.dumps({'mathematics':math}),offset)
        first = await add(student,100,30,'40 days')
        best = await add(student,120,40,'1 minute')
        second = await add(other,110,35,'2 minutes')
        await add(student,105,32,'0 seconds')
        before = await self.pool.fetchval('SELECT count(*) FROM ent_trial_attempts')
        group = await self.pool.fetchval("INSERT INTO groups(code,title,direction,stream) VALUES('QA','QA group','','') RETURNING id")
        await self.pool.execute('INSERT INTO group_students(group_id,student_id) VALUES($1,$2)',group,student)
        response = await self.request('GET','/ent-trial/leaderboard?category=general','student')
        self.assertEqual(response.status_code,200,response.text)
        general = response.json()['general']
        self.assertEqual([r['score'] for r in general['items']],[120,110])
        self.assertEqual(general['participant_count'],2)
        self.assertEqual(general['completed_attempt_count'],4)
        self.assertEqual(general['average_score'],108.75)
        self.assertEqual(general['personal'],{'rank':1,'best_score':120.0,'attempt_count':3,'recent_score':105.0,'previous_score':120.0})
        self.assertEqual(general['items'][0]['attempt_id'],best)
        self.assertIsNone(general['items'][1]['attempt_id'])
        self.assertEqual(general['items'][1]['subjects'],[])
        self.assertEqual(general['items'][0]['groups'],['QA'])
        response = await self.request('GET','/ent-trial/leaderboard?mode=attempts&category=general','admin')
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual([r['score'] for r in response.json()['general']['items']],[120,110,105,100])
        self.assertEqual(response.json()['general']['items'][1]['attempt_id'],second)
        response = await self.request('GET','/ent-trial/leaderboard?category=general&q=Other','admin')
        self.assertEqual(response.json()['general']['items'][0]['rank'],2)
        response = await self.request('GET',f'/ent-trial/leaderboard?mode=attempts&student_id={student}&category=general','admin')
        self.assertEqual(response.json()['general']['matching_count'],3)
        self.assertEqual({r['attempt_id'] for r in response.json()['general']['items']}&{first,best},{first,best})
        self.assertEqual((await self.request('GET',f'/ent-trial/leaderboard?student_id={other}','student')).status_code,403)
        filtered = (await self.request('GET',f'/ent-trial/leaderboard?group_id={group}&category=mathematics','student')).json()
        math = next(g for g in filtered['subjects'] if g['subject']=='mathematics')
        self.assertEqual(math['participant_count'],1)
        self.assertEqual(math['items'][0]['score'],40)
        self.assertEqual((await self.request('GET',f'/ent-trial/leaderboard?group_id={group}','teacher')).status_code,403)
        month = (await self.request('GET','/ent-trial/leaderboard?period=month&category=general','admin')).json()['general']
        self.assertEqual(month['completed_attempt_count'],3)
        self.assertEqual(await self.pool.fetchval('SELECT count(*) FROM ent_trial_attempts'),before)
