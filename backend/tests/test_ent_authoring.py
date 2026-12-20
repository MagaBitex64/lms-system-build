import unittest
from io import BytesIO
from core.ent_authoring import parse_tagged, document_text, export_document
from tests import test_ent_integration as fixture
from tests.test_ent_rules import fixture as exam_fixture


class AuthoringTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixture.EntIntegrationTests.asyncSetUp
    cleanup_database = fixture.EntIntegrationTests.cleanup_database

    async def test_full_word_import_bank_assembly_and_export(self):
        _, questions, contexts = exam_fixture()
        for question in questions:
            question["prompt"] += f" — {question['position']+1}"
        source = export_document(questions, contexts)
        r = await self.client.post('/ent-trial/admin/variants', json={'title':'Import fixture','combination':'infmat'})
        vid = r.json()['id']
        r = await self.client.post(f'/ent-trial/admin/variants/{vid}/import-docx',files={'file':('exam.docx',source)})
        self.assertEqual(r.status_code,200,r.text)
        batch = r.json()
        self.assertEqual(len(batch['questions']),120)
        self.assertEqual(batch['warnings'],[])
        self.assertEqual(await self.conn.fetchval('SELECT count(*) FROM ent_questions'),0)
        for q in batch['questions']:
            q['variant_id']=vid
        r = await self.client.post(f'/ent-trial/admin/variants/{vid}/import-confirm',json=batch)
        self.assertEqual(r.status_code,200,r.text)
        self.assertEqual(r.json()['count'],120)
        self.assertEqual((await self.client.post(f'/ent-trial/admin/variants/{vid}/import-confirm',json=batch)).status_code,409)
        r = await self.client.get(f'/ent-trial/admin/variants/{vid}/questions')
        self.assertTrue(r.json()['validation']['ready'])
        self.assertEqual(await self.conn.fetchval('SELECT count(*) FROM ent_questions WHERE difficulty IS NULL'),120)
        r = await self.client.post(f'/ent-trial/admin/variants/{vid}/bank',json={'topic':'QA'})
        self.assertEqual(r.status_code,200,r.text)
        self.assertGreater(r.json()['count'],0)
        r = await self.client.post(f'/ent-trial/admin/variants/{vid}/bank',json={'topic':'QA'})
        self.assertEqual(r.json()['count'],0)
        other = (await self.client.post('/ent-trial/admin/variants',json={'title':'Assembled','combination':'infmat'})).json()['id']
        r = await self.client.post(f'/ent-trial/admin/variants/{other}/assemble')
        self.assertEqual(r.status_code,200,r.text)
        self.assertEqual(r.json()['count'],120)
        ready = await self.client.get(f'/ent-trial/admin/variants/{other}/questions')
        self.assertTrue(ready.json()['validation']['ready'])
        exported=await self.client.get(f'/ent-trial/admin/variants/{other}/export-docx')
        self.assertEqual(exported.status_code,200)
        self.assertEqual(len(parse_tagged(document_text(exported.content,'.docx'))['questions']),120)
        self.actor=self.users['student']
        self.assertEqual((await self.client.get('/ent-trial/admin/bank')).status_code,403)
        self.assertEqual((await self.client.post(f'/ent-trial/admin/variants/{other}/assemble')).status_code,403)
        self.actor=self.users['teacher']
        self.assertEqual((await self.client.get('/ent-trial/admin/bank')).status_code,403)

    async def test_pdf_import_preview_with_explicit_answer_key(self):
        from pypdf import PdfWriter
        from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject
        writer = PdfWriter()
        page = writer.add_blank_page(width=612, height=792)
        font = DictionaryObject({NameObject("/Type"):NameObject("/Font"), NameObject("/Subtype"):NameObject("/Type1"), NameObject("/BaseFont"):NameObject("/Helvetica")})
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"):DictionaryObject({NameObject("/F1"):writer._add_object(font)})})
        lines = ["<subject> math_literacy", "<question> 1 2+2?", "<variant> 4", "<variant> 5", "<variant> 6", "<variant> 7", "<key> A"]
        stream = DecodedStreamObject()
        stream.set_data(("BT /F1 12 Tf 14 TL 50 700 Td " + " T* ".join(f"({line}) Tj" for line in lines) + " ET").encode())
        page[NameObject("/Contents")] = writer._add_object(stream)
        output = BytesIO()
        writer.write(output)
        vid=(await self.client.post('/ent-trial/admin/variants',json={'title':'PDF','exam_mode':'single','single_subject':'math_literacy'})).json()['id']
        r=await self.client.post(f'/ent-trial/admin/variants/{vid}/import-docx',files={'file':('exam.pdf',output.getvalue())})
        self.assertEqual(r.status_code,200,r.text)
        self.assertEqual(r.json()['warnings'],[])
        self.assertTrue(r.json()['questions'][0]['options'][0]['is_correct'])
        self.assertEqual(await self.conn.fetchval('SELECT count(*) FROM ent_questions'),0)

    async def test_shortage_and_invalid_batch_are_atomic(self):
        vid=(await self.client.post('/ent-trial/admin/variants',json={'title':'Empty','exam_mode':'single','single_subject':'math_literacy'})).json()['id']
        r=await self.client.post(f'/ent-trial/admin/variants/{vid}/assemble')
        self.assertEqual(r.status_code,422)
        q={'variant_id':vid,'subject':'math_literacy','position':0,'prompt':'2+2?','question_type':'single_choice','options':[{'text':str(x),'is_correct':x==4} for x in (4,5,6,7)]}
        r=await self.client.post(f'/ent-trial/admin/variants/{vid}/import-confirm',json={'questions':[q,{**q,'position':1,'options':[]}]})
        self.assertEqual(r.status_code,422)
        self.assertEqual(await self.conn.fetchval('SELECT count(*) FROM ent_questions'),0)
