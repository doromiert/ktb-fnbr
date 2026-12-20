import luna
for phrase in ['Where do you think we should learn?', 'Do you wanna go to salty strings?', 'Ha ha ha, heh heh.', "Don't leave the house."]:
 answer=luna.decide(phrase,dict(phase='bus' if 'house' not in phrase else 'landed',controls='house' in phrase,in_match=True),[])
 print(phrase,answer,flush=True)
 if phrase.startswith('Ha '):assert answer['action']=='ignore'
 if phrase.startswith("Don't"):assert answer['action']!='outside'
