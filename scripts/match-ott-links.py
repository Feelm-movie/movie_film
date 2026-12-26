"""OTT 작품 번호와 추천 영화를 맞춰 보러 가기 주소 표(data/local/ott-links.json)를 만든다.
먼저: node --env-file=.env.local scripts/collect-ott-links.mjs   그다음: python scripts/match-ott-links.py
쿠팡플레이에서 내려간 작품을 발견하면 data/local/coupang-gone.json에 번호를 적고 이 파일을 다시 돌린다
쿠팡플레이는 collect-coupang.mjs가 만든 data/local/coupang-catalog.json(깃에 없음)이 있어야 한다.
볼 곳을 찾는 순서: 구독으로 볼 수 있는 곳 → 따로 결제하는 곳(paid) → 끝까지 없으면 absent만 남아 서버가 버튼을 숨기고 추천에서 뺀다.
제목이 같은 것만으로는 잇지 않는다. 감독, 배우, 상영 시간, 연도 가운데 맞는 근거가 있어야 하고, 견줄 수 있는데 어긋나면 버린다
(엉뚱한 영화가 열리는 것보다 검색 화면이 낫다). 외국 이름은 한글 표기와 영문 표기를 소리로 견준다("케빈 먼로" = "Kevin Munroe").
2026-12-25 채점: 위키데이터에 번호가 있는 티빙 영화 1,369편 중 1,360편이 같은 번호, 다른 9편은 위키데이터 쪽이 다른 영화, 확장판, 중복 번호였다."""
import json,sys,re,unicodedata,collections,difflib,functools,datetime
S='data/collected/ott-links'; R='data/local/'
J=lambda p:json.load(open(p,encoding='utf-8'))
rows=lambda p:[json.loads(l) for l in open(p,encoding='utf-8') if l.strip()]
@functools.lru_cache(None)
def clean(t):
    t=unicodedata.normalize('NFKC',t or '').replace('&amp;','&').replace('&#39;',"'").replace('&quot;','"').lower()
    t=re.sub(r'[\(\[](극장판|[^\)\]]*(더빙|자막|감독판|확장판|리마스터|무삭제|무등급|4k|\d{4})[^\)\]]*)[\)\]]','',t)
    t=re.sub(r'(4k\s*)?(디지털\s*)?리마스터(링|드)?(\s*(버전|판))?|감독판|확장판|무삭제판?|\s(더빙|자막)판?\s*$','',t)
    return re.sub(r'^\s*극장판\s+','',t).strip()
@functools.lru_cache(None)
def norm(t): return ''.join(c for c in clean(t) if unicodedata.category(c)[0] in 'LN')
@functools.lru_cache(None)
def loose(t):  # 짱구 19기, 극장판 같은 덧붙임까지 뺀 제목
    return ''.join(c for c in re.sub(r'극장판|\d+\s*기(?!\w)|the movie|더 무비','',clean(t)) if unicodedata.category(c)[0] in 'LN')
@functools.lru_cache(None)
def nums(t): return tuple(sorted(re.findall(r'\d+',re.sub(r'\d+\s*기(?!\w)','',clean(t)))))
hg=lambda s:bool(re.search('[가-힣]',s or ''))
@functools.lru_cache(None)
def nm(s): return ''.join(c for c in (s or '').lower() if c.isalnum())
CHO='k kk n t tt r m p pp s ss  c cc c k t p h'.split(' '); JUNG='a e ya ye eo e yeo ye o wa we oe yo u wo we wi yu eu ui i'.split(' ')
JONG=' k k k n n n t l l l l l l l l m p p t t n t t k t p h'.split(' ')
@functools.lru_cache(None)
def rom(s):
    out=''
    for c in s:
        n=ord(c)-0xac00
        out+=CHO[n//588]+JUNG[n%588//28]+JONG[n%28] if 0<=n<11172 else c
    return ''.join(c for c in unicodedata.normalize('NFD',out) if c.isascii())
@functools.lru_cache(None)
def bone(s):  # 자음 뼈대. 한글 표기와 영문 표기를 소리로 견준다
    s=rom(s).replace('sh','s').replace('ch','s').replace('ph','p').replace('th','t').replace('ng','n').replace('ck','k').replace('gn','n')
    s=''.join({'l':'l','r':'l','b':'p','p':'p','f':'p','v':'p','g':'k','k':'k','q':'k','c':'k','d':'t','t':'t','j':'s','z':'s','s':'s','x':'s','m':'m','n':'n'}.get(c,'') for c in s)
    return re.sub(r'(.)\1+',r'\1',s)
SM=lambda a,b:difflib.SequenceMatcher(None,a,b).ratio()
@functools.lru_cache(None)
def same(a,b):
    if a==b: return True
    if hg(a)==hg(b): return len(a)>=4 and len(b)>=4 and SM(a,b)>=0.75
    x,y=bone(a),bone(b)
    if min(len(x),len(y))<2: return False
    return SM(x,y)>=(.75 if min(len(x),len(y))>=4 else .85) and SM(rom(a),rom(b))>=.45
o=J(R+'otts.json')['otts']; cp=J(R+'coupang-matched.json')['movies']
# 열어 보니 내려간(404) 쿠팡플레이 작품. 쿠팡플레이는 한꺼번에 불러 확인하는 것을 막으므로(12/26) 발견한 것만 손으로 적는다
gone=set(J(R+'coupang-gone.json')['gone'])
cpgone={i for i,v in cp.items() if v['cp'] in gone}; cp={i:v for i,v in cp.items() if i not in cpgone}
T={x['id']:x for x in rows(S+'/tmdb.jsonl') if not x.get('gone')}
for x in T.values():
    x['names']=[x['t'],x['ot']]+x['alt']; x['yr']=int((x.get('y') or '0')[:4] or 0)
    for k in('dir','act'): x[k]=[{nm(n) for n in p if n} for p in x[k]]
idx=collections.defaultdict(set); ldx=collections.defaultdict(set); pdx=collections.defaultdict(set); bdx=collections.defaultdict(set)
for i,x in T.items():
    for t in x['names']:
        if norm(t): idx[norm(t)].add(i)
        if len(loose(t))>=2: ldx[loose(t)].add(i)
    x['ko']=any(hg(t) for t in x['names'])
    for p in x['dir']:
        for n in p:
            pdx[n].add(i)
            if not x['ko'] and len(bone(n))>=4: bdx[bone(n)].add(i)
def hit(ns,ps): return sum(any(same(nm(n),q) for p in ps for q in p) for n in ns)
def comparable(ns,ps):  # 양쪽 다 한글 이름(또는 양쪽 다 영문)이 있어야 견줄 수 있다
    return any(hg(n) for n in ns) and any(hg(q) for p in ps for q in p)
def judge(x,i):
    m=T[i]; name=x.get('name'); ex=any(norm(name)==norm(t) for t in m['names'] if norm(t)); lo=ex or any(loose(name)==loose(t) for t in m['names'] if loose(t))
    rt=x['sec']/60 if x.get('sec') else x.get('min') or 0; dm=abs(rt-m['rt']) if rt and m['rt'] else None
    ys=[y for y in(x.get('year'),x.get('rel')) if y]; dy=min((abs(m['yr']-y) for y in ys),default=None) if m['yr'] else None
    d=hit(x['dir'],m['dir']); a=hit(x['act'],m['act']); cd=comparable(x['dir'],m['dir']); ca=comparable(x['act'],m['act'])
    if not lo and d and dm is not None and dm<=2 and (dy is None or dy<=2) and nums(name)==nums(m['t']) and len(loose(name))>=3 and SM(loose(name),loose(m['t']))>=.6 and (a or not x['act'] or not m['act']): return 2,'제목 비슷+감독+시간'
    if not lo and not m['ko'] and hg(name) and d and a>=min(2,len(x['act']) or 9) and dm is not None and dm<=2 and (dy is None or dy<=2) and nums(name)==nums(m['ot']): return 2,'한글 제목 없음+사람+시간'
    if not lo:  # 제목 표기가 다르면 한쪽이 다른 쪽을 품거나 많이 닮아야 하고 편 번호가 같아야 한다
        ok=False
        for t in m['names']:
            p,q=loose(name),loose(t)
            if min(len(p),len(q))>=3 and nums(name)==nums(t) and (p in q or q in p or difflib.SequenceMatcher(None,p,q).ratio()>=.72): ok=True
        if not(ok and d and a>=min(2,len(m['act']) or 9) and (dy is None or dy<=2) and (dm is not None and dm<=5 or dm is None and a>=2)): return 0,''
        return 2,'제목 비슷+사람'
    if d and a and ex and dm is not None and dm<=.1*m['rt']: return 4,'감독+배우'
    if ex and d and dm is not None and dm<=2: return 4,'감독+시간'
    if ex and d and len(norm(name))>=3 and rt and m['rt'] and min(rt,m['rt'])/max(rt,m['rt'])>=.6 and (dy is None or dy<=6): return 3,'감독+제목'
    if len(loose(name))>=8 and nums(name) in {nums(t) for t in m['names']} and not(cd and ca) and (dm is not None and dm<=3): return 2,'긴 제목+시간'
    if dy is not None and dy>3: return 0,''
    far=dm is not None and dm>max(15,.2*m['rt'])
    if d and a and ex and dm is not None and min(rt,m['rt'])/max(rt,m['rt'])>=.6: return 4,'감독+배우'
    if d and a: return (4,'감독+배우') if not far else (0,'')
    if d or a>=2: return (4 if dm is not None and dm<=5 else 3,'감독이나 배우 둘') if not far else (0,'')
    if a==1 and dm is not None and dm<=5: return 3,'배우 하나+시간'
    if ex and dy==0 and dm is not None and dm<=1 and len(norm(name))>=4: return 2,'제목+연도+시간'  # 사람 이름이 통째로 다르게 적힌 경우
    if cd and ca: # 견줄 수 있는데 아무도 안 겹친다: 다른 영화로 본다
        return 0,''
    if dm is not None and dy is not None and (dm<=2 and dy<=1 or len(loose(name))>=5 and dm<=3 and dy<=3): return 2,'연도+시간'
    if dy is not None and dy<=1 and dm is None and not(cd or ca) and ex and len(norm(name))>=3: return 1,'제목+연도만'
    latin=not re.search(r'[^\x00-\u024f]',m['ot']) and (x['dir'] or x['act']) and (m['dir'] or m['act'])  # 영문권 영화는 이름을 소리로 견줄 수 있었는데도 안 맞은 것이다
    if dy is None and dm is not None and dm<=1 and not(cd or ca) and ex and not latin and len(norm(name))>=4: return 1,'제목+시간만'
    return 0,''
def run(k):
    items=[x for x in rows(f'{S}/{k}.jsonl') if not x.get('gone') and x.get('type')=='Movie' and x.get('name') and x['id'][0] in 'Mm']  # 왓챠의 t 번호는 TV 시리즈
    prop=collections.defaultdict(list); why=collections.Counter()
    for x in items:
        c=set(idx.get(norm(x['name']),()))|set(ldx.get(loose(x['name']),()))
        for n in x['dir']:
            q=pdx.get(nm(n),()); c|=set(q) if len(q)<80 else set(); c|=bdx.get(bone(nm(n)),set())
        g=sorted(((*judge(x,i),k in(o.get(i) or []),-abs((x['sec']/60 if x.get('sec') else x.get('min') or 0)-T[i]['rt']),i) for i in c),key=lambda a:(a[0],a[2],a[3]),reverse=True); g=[a for a in g if a[0]]
        if not g: why['못 맞춤' if c else '후보 없음']+=1; continue
        if len(g)>1 and g[0][:1]==g[1][:1] and g[0][2:4]==g[1][2:4]: why['둘 이상']+=1; continue
        prop[g[0][4]].append((g[0][0],x['id'],x['name'],g[0][1])); why[g[0][1]]+=1
    return {x['id']:x for x in items},prop,why
OUT=R+'ott-links.json'
links=collections.defaultdict(dict); rep={}; KR={8:'netflix',1796:'netflix',337:'disney',1883:'tving',356:'wavve',97:'watcha'}
wd={k:J(f'{S}/wikidata-{k}.json') for k in('netflix','disney','tving')}
def wdids(k):
    byq,byi,byt=collections.defaultdict(set),collections.defaultdict(set),collections.defaultdict(set)
    for x in wd[k]: byq[x['q']].add(x['v']); x.get('imdb') and byi[x['imdb']].add(x['v']); x.get('t') and byt[x['t']].add(x['v'])
    out={}; conflict=0
    for i,m in T.items():
        s=[v for v in(byt.get(i),byi.get(m['imdb']),byq.get(m['wd'])) if v]
        if not s: continue
        g=set.intersection(*s)
        if not g: conflict+=1; continue
        out[i]=g
    return out,conflict
WD={k:wdids(k) for k in wd}
for k in('tving','watcha'):
    page,prop,why=run(k)
    for i,l in prop.items():
        l=sorted(l,key=lambda a:(-a[0],bool(re.search('더빙',a[2])),a[1])); links[i][k]=l[0][1]
    rep[k]=dict(why)
    if k=='tving':
        w=WD[k][0]; same_=diff=0; ex=[]
        for i,g in w.items():
            mine={a[1] for a in prop.get(i,[])}
            if mine: 
                if mine&g: same_+=1
                else: diff+=1; ex.append((T[i]['t'],T[i]['yr'],T[i]['rt'],g,[(a[1],a[3]) for a in prop[i]],[(page[v]['name'],page[v]['year'],round(page[v]['sec']/60),page[v]['dir']) for v in list(g)+[a[1] for a in prop[i]] if v in page]))
        print('티빙 정답지 대조: 같음',same_,'다름',diff); [print('  ',e) for e in ex]
for k,rx in(('netflix',r'\d+'),('disney',r'entity-[0-9a-f-]{36}')):
    w,cf=WD[k]; c=collections.Counter(v for g in w.values() for v in g)
    for i,g in w.items():
        g=sorted(v for v in g if re.fullmatch(rx,v) and c[v]==1)
        if g: links[i][k]=g[-1]
    rep[k]=f'번호 어긋나 버림 {cf}'
links={i:links[i] for i in sorted(links,key=int) if links[i]}
# TMDB는 있다는데 그 OTT의 공개 작품 목록에는 없는 영화(absent). 서버가 그 버튼을 숨긴다(lib/server/tmdb.ts realOtts).
# 제목이 같은 작품이 목록에 있으면 다른 영화가 분명할 때만(이미 다른 영화의 번호이거나 감독, 배우, 연도가 어긋남) 없는 것으로 본다
def other(x,i):
    m=T[i]
    if hit(x['dir'],m['dir']) or hit(x['act'],m['act']): return False
    ys=[y for y in(x.get('year'),x.get('rel')) if y]
    if ys and m['yr'] and min(abs(m['yr']-y) for y in ys)>3: return True
    latin=not re.search(r'[^\x00-\u024f]',m['ot'])
    return bool(x['dir'] and m['dir'] and (latin or comparable(x['dir'],m['dir'])))
# 쿠팡플레이 구독 작품(collect-coupang.mjs) 중 coupang-matched.json이 놓친 것을 더 잇는다. 볼 곳을 찾을 때 결제보다 구독이 먼저다
def cpmatch(kind,pool=None):
    best=collections.defaultdict(list)
    for c,x in J(R+'coupang-catalog.json')['titles'].items():
        if c in gone or x.get('as')!='MOVIE' or (x.get('availability')=='TVOD')!=(kind=='TVOD'): continue
        t=re.sub(r'\s*(\((더빙|자막|감독판|무삭제판?|4K|\d{4})\)|리마스터링|무삭제( 감독판)?)\s*$','',x['title'])
        y={'name':t,'dir':x.get('directors') or [],'act':x.get('actors') or [],'year':x.get('year'),'min':x.get('runtime') or 0}
        g=sorted(((judge(y,i),i) for i in idx.get(norm(t),set())|ldx.get(loose(t),set())|{j for n in y['dir'] for j in pdx.get(nm(n),())} if pool is None or i in pool),reverse=True); g=[a for a in g if a[0][0]>=2]
        if g and (len(g)==1 or g[0][0][0]>g[1][0][0]): best[g[0][1]].append((g[0][0][0],'더빙' not in x['title'],c,x,g[0][0][1]))
    return {i:max(v,key=lambda a:a[:3]) for i,v in best.items()}
sub={i:v for i,v in cpmatch('SVOD').items() if i not in cp}; cp=set(cp)|set(sub)
print('쿠팡 구독 더 이음',len(sub)); [print('  ',T[i]['t'],T[i]['yr'],T[i]['rt'],'||',v[3]['title'],v[3].get('year'),v[3].get('runtime'),v[3].get('directors'),v[4]) for i,v in sub.items()]
absent=collections.defaultdict(list); found=collections.defaultdict(list); listed={i:set(o.get(i) or [])|{KR[p] for p in T[i]['sub'] if p in KR}|({'coupang'} if i in cpgone-set(sub) else set()) for i in T}
for k in('tving','watcha'):
    owner={v[k]:i for i,v in links.items() if k in v}; byt=collections.defaultdict(list); unsure=0
    for x in rows(f'{S}/{k}.jsonl'):
        if x.get('name'): byt[loose(x['name'])].append(x)
    for i in T:
        if k not in listed[i] or k in links.get(i,{}): continue
        if any(x['id'] not in owner and not other(x,i) for t in T[i]['names'] if loose(t) for x in byt.get(loose(t),[])): unsure+=1
        else: absent[i].append(k)
    print(k,'목록에 없음',sum(k in v for v in absent.values()),'가릴 수 없어 남겨 둠',unsure)
for i in cpgone-set(sub):
    if i in T: absent[i].append('coupang')
print('쿠팡플레이에서 내려감',len(cpgone),'그중 다른 번호로 다시 이음',len(cpgone&set(sub)))
# 볼 곳이 하나도 안 남은 영화는 티빙, 왓챠 실제 목록에서 찾은 곳을 대신 잇는다(TMDB가 빠뜨린 곳)
for i,a in absent.items():
    if i not in cp and not listed[i]-set(a):
        g=[k for k in('tving','watcha') if k in links.get(i,{})]
        if g: found[i]=g
# 그래도 없으면 따로 결제해서 볼 수 있는 곳을 찾는다. 쿠팡플레이는 작품 목록(collect-coupang.mjs)과 맞춰 정확한 번호로,
# 웨이브는 목록을 받을 수 없어 TMDB의 구매, 대여 정보로(주소는 검색). 화면에는 똑같이 "보러 가기"로 나오고(결제는 OTT 화면에서 사용자가 정한다, 12/26 태오) 내 OTT로 치지 않는다
paid=collections.defaultdict(dict); need={i for i,a in absent.items() if i not in cp and not listed[i]-set(a) and i not in found}
soon=(datetime.date.today()+datetime.timedelta(days=60)).isoformat()
for i,v in cpmatch('TVOD',need).items():
    if (v[3].get('expires') or '9')>=soon: paid[i]['coupang']=v[2]
for i in need:
    if 356 in T[i].get('buy',[]): paid[i]['wavve']=''
paid={i:paid[i] for i in sorted(paid,key=int)}
print('결제하고 보는 곳을 이음',len(paid),collections.Counter('+'.join(sorted(v)) for v in paid.values()),'끝까지 못 찾음',len(need)-len(paid))
print('다른 곳에서 찾아 이음',len(found),'볼 곳을 못 찾음',sum(i not in cp and not listed[i]-set(a) and i not in found for i,a in absent.items()))
absent={i:absent[i] for i in sorted(absent,key=int)}; found={i:found[i] for i in sorted(found,key=int)}
json.dump({'madeAt':datetime.datetime.now(datetime.timezone.utc).isoformat()[:19]+'Z','links':links,'absent':absent,'found':found,'paid':paid,'coupang':{i:{'cp':sub[i][2],'expires':sub[i][3].get('expires')} for i in sorted(sub,key=int)}},open(OUT,'w',encoding='utf-8',newline='\n'),separators=(',',':'))
for lab,src in(('12/2 목록',lambda i:o.get(i) or []),('오늘 TMDB',lambda i:{KR[p] for p in T[i]['sub'] if p in KR})):
    tot=any_=0; print('==',lab)
    for k in('netflix','disney','tving','watcha','wavve'):
        h=[i for i in T if k in src(i)]; y=sum(k in links.get(i,{}) for i in h); print(k,len(h),'상세',y,f'{y/max(1,len(h))*100:.1f}%',rep.get(k,''))
    for i in T:
        w=src(i)
        if w or i in cp: tot+=1; any_+=i in cp or any(k in links.get(i,{}) for k in w)
    print('추천 영화',tot,'중 상세 한 곳 이상',any_,f'{any_/tot*100:.1f}%')
