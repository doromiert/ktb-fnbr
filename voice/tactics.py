"""Decode local bot observations and check proposed actions against live state."""
import math
EXTRA=('avoid','avoid_ping','clear_zone','go','equip','use','regroup','rotate')
RESULTS=('reserved','cleared','moving','arrived','equipped','using','no_item','no_path','excluded')
AUTONOMOUS={'go','use','equip','rotate','regroup','outside','loot'}
def extend(st,parts):
 if not parts:return st
 st.update(weapons=[],items=[],nearby={})
 for field in parts:
  kind,*a=field.split(':')
  if kind=='v2':
   session,x,y,px,py,wood,stone,metal,air,storm=map(int,a)
   st.update(session=session,position=[x,y],human=[px,py],materials=[wood,stone,metal],airborne=bool(air),escaping_storm=bool(storm))
  elif kind in ('circle','zone','enemy'):st[kind]=list(map(int,a))
  elif kind=='spot':
   i,x,y=map(int,a)
   st['nearby'][('gun','consumable','ammo_or_material','chest')[i]]=[x,y]
  elif kind=='gun':
   i,name,rarity,loaded,usable,held=a
   st['weapons'].append(dict(slot=int(i),kind=name,rarity=int(rarity),loaded=int(loaded),usable=bool(int(usable)),held=bool(int(held))))
  elif kind=='item':
   i,n,h,hcap,s,scap,ds=map(int,a)
   st['items'].append(dict(slot=i,count=n,heal=h,health_cap=hcap,shield=s,shield_cap=scap,seconds=ds/10))
 if 'session' not in st:raise ValueError('incomplete snapshot')
 return st

def validate(decision,before,now):
 if not now or before.get('session')!=now.get('session'):return 'offline'
 act=decision['action']
 if act not in EXTRA:return None
 if 'session' not in now or now['airborne']:return 'unavailable'
 if act in ('equip','use'):
  field='weapons' if act=='equip' else 'items'
  def find(st):
   return next((row for row in st[field] if row['slot']==decision.get('slot')),None)
  item=find(now)
  if not item or find(before)!=item:return 'no_item'
  if act=='equip' and not item['usable']:return 'no_item'
  if act=='use' and not (item['count'] and ((item['heal'] and now['hp']<item['health_cap']) or (item['shield'] and now['shield']<item['shield_cap']))):return 'no_item'
 if act=='go':
  p=[decision.get('x'),decision.get('y')]
  if any(type(n)!=int or not -2048<=n<=2047 for n in p) or math.dist(p,now['position'])>120:return 'no_path'
  if 'zone' in now and math.dist(p,now['zone'])<17:return 'excluded'
  if 'circle' in now:
   x,y,r=now['circle']
   if math.dist(p,[x,y])>max(r,math.dist(now['position'],[x,y])):return 'no_path'
 return None

def arguments(decision):
 if decision['action']=='go':return f" {decision['x']} {decision['y']}"
 if decision['action'] in ('equip','use'):return f" {decision['slot']} 0"
 return ''

def priority(st):
 if st['airborne'] or st['fight'] or st['escaping_storm'] or st['verb']!='auto':return None
 if 'zone' in st and math.dist(st['position'],st['zone'])<17:return None
 if any((i['heal'] and st['hp']<i['health_cap']) or (i['shield'] and st['shield']<i['shield_cap']) for i in st['items']):return 'recovery'
 if st['dist']>45:return 'separation'
 if st['nearby'] and (st['guns']<2 or 'chest' in st['nearby']):return 'loot'
 if st['weapons'] or 'circle' in st:return 'positioning'
 return None
