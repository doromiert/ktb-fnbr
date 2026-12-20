import duo
from unittest.mock import patch
with patch.object(duo,'run',return_value=b'[{"gameMode":"FORTATHENA","currentPlayers":1,"started":false}]'):assert duo.in_match()
with patch.object(duo,'run',return_value=b'[{"gameMode":"FORTATHENA","currentPlayers":0}]'):assert not duo.in_match()
air=dict(hp=100,shield=0,dist=2,guns=0,status='air',fight=0)
for phase,state,phrase,action,result in [('dropping',None,'Are we in game?','chat',None),('dropping',None,'Follow me','follow',None),('unfilled',None,'Follow me','chat',None),('linked',air,'Land here','follow','air_follow'),('bus',None,'Do you wanna go to salty springs?','chat',None),('linked',air,'Search for loot','loot','on_landing')]:
 with patch.object(duo,'link_phase',return_value=phase),patch.object(duo,'read_state',return_value=state),patch.object(duo,'in_match',return_value=True),patch.object(duo,'issue',return_value=result) as issue,patch.object(duo.luna,'decide',return_value=dict(action=action,speech='Unique model output.')) as llm,patch.object(duo,'emit'):
  assert duo.respond(phrase)=='Unique model output.'
  assert llm.call_args.args[0]==phrase
  assert llm.call_args.args[1]['phase']==('gliding' if state else phase)
  assert issue.call_count==int(result is not None)
  assert llm.call_count==(2 if result=='on_landing' or (not state and action!='chat') else 1)
print('All six reply paths use Luna and validate orders')
with patch.object(duo,'read_state',return_value=air),patch.object(duo,'issue') as issue,patch.object(duo.luna,'decide',return_value=dict(action='ignore',speech='')):
 history=duo.HISTORY.copy()
 assert duo.respond('ha ha') is None and not issue.called and duo.HISTORY==history
print('Ignore suppresses order, reply and history')
