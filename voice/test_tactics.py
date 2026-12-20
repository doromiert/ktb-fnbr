import copy,sys,tempfile,time
from pathlib import Path
from unittest.mock import patch
import duo,tactics,luna
with tempfile.TemporaryDirectory() as d:
 p=Path(d)
 (p/'state.txt').write_text(f'{int(time.time())-1} auto auto 0 70 0 2 20 0 v2:1797780020:100:100:120:100:80:40:0:0:0 circle:100:100:250 gun:0:shotgun:2:5:1:0 gun:1:assault_rifle:3:20:1:1 item:0:2:0:0:25:50:20 item:1:1:100:100:0:0:100 spot:3:65:115 spot:0:90:80')
 st=duo.read_state(p)
assert tactics.priority(st)=='recovery'
go=dict(action='go',x=65,y=115)
use=dict(action='use',slot=0)
assert tactics.arguments(go)==' 65 115'
assert tactics.validate(go,st,st)==None
assert tactics.validate(go,st,dict(st,zone=[66,115]))=='excluded'
assert tactics.validate(dict(go,x=800),st,st)=='no_path'
assert tactics.validate(use,st,dict(st,shield=50))=='no_item'
assert tactics.validate(use,st,dict(st,session=5))=='offline'
other=copy.deepcopy(st)
other['items'][0]['shield']=50
assert tactics.validate(use,st,other)=='no_item'
with patch.object(duo,'read_state',return_value=st),patch.object(duo,'issue',return_value='using') as issue:
 assert duo.dispatch(use,st)=='using'
 issue.assert_called_once_with('use',arguments=' 0 0')
 duo.VOICE_ACTIVE.set()
 assert duo.dispatch(go,st,True)=='superseded'
 duo.VOICE_ACTIVE.clear()
print('Tactics checks passed',flush=True)
if '--live' in sys.argv:
 for phrase in ["Don't loot the house I'm standing in, leave it to me.",'Pick a waypoint and pathfind to that nearby chest','Use the small shield potion','Assess the current observation.']:
  decision=luna.decide(phrase,dict(st,controls=True,phase='landed',in_match=True,autonomous=phrase.startswith('Assess')),[])
  print(decision,tactics.validate(decision,st,st),flush=True)
