from unittest.mock import patch
import duo,time
st={'verb':'auto','status':'auto','hp':78,'shield':25,'guns':2,'dist':16,'fight':0}
with patch.object(duo,'read_state',return_value=None) as state,patch.object(duo,'in_match',return_value=True),patch.object(duo,'link_phase',return_value='bus'),patch.object(duo,'issue',return_value='leaving') as issue,patch.object(duo,'emit'):
 for q in ['Where should we land?', 'Do you wanna go to salty springs?', 'Leave the house I am in, please.','How much health do you have?']:
  if q.startswith('Leave'):state.return_value=st
  t=time.monotonic()
  print(q,duo.respond(q),issue.call_args_list,round(time.monotonic()-t,2),flush=True)
 issue.assert_called_once_with('outside')
