import tempfile,unittest
from pathlib import Path
import graphics as g
class Profiles(unittest.TestCase):
 def test_sizes(self):
  self.assertEqual(g.sizes(dict(output=2160,mode='fsr',scale=67,sharp=15)),(3840,2160,2560,1440))
  self.assertEqual(g.sizes(dict(output=1080,mode='nis',scale=85,sharp=10)),(1920,1080,1632,918))
  for invalid in [dict(output=4320),dict(mode='shell'),dict(sharp=21),dict(scale=50)]:
   with self.assertRaises(ValueError):g.validate(g.DEFAULT|invalid)
 def test_windows(self):
  with tempfile.TemporaryDirectory() as tmp:
   p=Path(tmp)/'GameUserSettings.ini'
   raw=b'[ScalabilityGroups]\r\nsg.ResolutionQuality=100.000000\r\nOther=1\r\n'
   p.write_bytes(raw)
   g.windows_scale(p,85)
   self.assertEqual(p.read_bytes(),raw.replace(b'100.',b'85.'))
   g.windows_scale(p,100)
   self.assertEqual(p.read_bytes(),raw)
   self.assertEqual(p.with_suffix('.ktb-backup.ini').read_bytes(),raw)
if __name__=='__main__':unittest.main()
