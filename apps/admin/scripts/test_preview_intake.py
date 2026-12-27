import json
import runpy
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch, Mock

module=runpy.run_path(str(Path(__file__).with_name('preview-intake.py')))


class IntakeTest(unittest.TestCase):
    def test_session_cleanup(self):
        cloud=Mock()
        reply=SimpleNamespace(ok=True,status_code=200,json=lambda:{'includedPermissions':list(module['PERMS'])})
        serve=Mock(side_effect=KeyboardInterrupt)
        session=module['session']
        with patch.dict(session.__globals__,cloud=cloud,preview={'serve':serve},check_target=Mock(),request=Mock(return_value=reply)):
            with self.assertRaises(KeyboardInterrupt):
                session('.',{})
            add,remove=cloud.call_args_list
            self.assertEqual(add.args[1],'add-iam-policy-binding')
            self.assertEqual(remove.args[1],'remove-iam-policy-binding')
            self.assertEqual(add.args[2:],remove.args[2:])
            self.assertIn('/databases/astralink-sandbox" && request.time < timestamp(',add.args[-2])
            self.assertNotIn('datastore.entities.delete',module['PERMS'])
            reply.json=lambda:{'includedPermissions':['datastore.entities.delete']}
            with self.assertRaises(SystemExit):
                session('.',{})
            self.assertEqual(cloud.call_count,2)

    def test_rotation(self):
        rotate=module['rotate']
        uid='astralink09_author_'+'1'*16
        with tempfile.TemporaryDirectory() as tmp, patch.object(Path,'home',return_value=Path(tmp)), patch('getpass.getpass',return_value='synthetic-fixture-only'),patch('time.sleep'):
            path=Path(tmp)/'.astralink-test'/'author.json'
            path.parent.mkdir()
            path.write_text(json.dumps(dict(localId=uid,email=uid+'@example.invalid',targetProjectId=module['P'],password='before')))
            path.chmod(0o600)
            reply=SimpleNamespace(ok=False,json=lambda:{'localId':uid})
            with patch.dict(rotate.__globals__,request=Mock(return_value=reply)):
                with self.assertRaises(SystemExit):
                    rotate('key',uid,'token')
                self.assertEqual(json.loads(path.read_text())['password'],'before')
                reply.ok=True
                rotate('key',uid,'token')
                self.assertEqual(path.stat().st_mode & 0o077,0)
                self.assertEqual(json.loads(path.read_text())['password'],'synthetic-fixture-only')
