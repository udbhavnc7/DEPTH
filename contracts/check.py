"""Offline planning checks. Run with Python 3.10+, PyYAML and jsonschema."""
import copy
import hashlib
import json
import re
import sqlite3
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator, FormatChecker

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

def require(expr, reason):
    if not expr:
        raise ValueError(reason)

def load(name):
    return json.loads((HERE/'examples'/(name+'.json')).read_text(encoding='utf8'))

def scope_checks(result):
    require(result['scope']['snapshot'].startswith('pg'+result['scope']['major']+'-'), 'fixture snapshot')
    ids = set()
    for n, hit in enumerate(result['hits'], 1):
        require(hit['rank'] == n and hit['chunk_id'] not in ids, 'rank or duplicate')
        ids.add(hit['chunk_id'])
        require('/docs/'+result['scope']['major']+'/' in hit['url'], 'wrong release')
        buf = hit['excerpt'].encode()
        require(hashlib.sha256(buf).hexdigest() == hit['chunk_sha256'], 'fixture digest')
        require(hit['start_byte'] == 0 and hit['end_byte'] == len(buf), 'fixture byte range')
        if hit['trace']:
            t=hit['trace']
            for mode in ('dense','lexical'):
                r=t[mode+'_rank']
                part=0 if r is None else 1/(t['k']+r)
                require(abs(part-t[mode+'_part']) < 1e-12, 'rank contribution')
    if result['finding']:
        require(set(result['finding']['evidence']) <= ids, 'unknown finding evidence')
    return ids

def answer_checks(answer):
    ids=scope_checks(answer['results'])
    for claim in answer['claims']:
        require(set(claim['evidence']) <= ids,'unknown claim reference')

def expect_failure(callback, kind=ValueError):
    try:
        callback()
    except kind:
        return
    raise ValueError('Expected rejection')

def check_api():
    api=yaml.safe_load((HERE/'openapi.yaml').read_text(encoding='utf8'))
    require(api['openapi']=='3.1.0' and len(api['paths'])==4, 'API surface')
    schemas=api['components']['schemas']
    def validator(name):
        schema={'$ref':'#/components/schemas/'+name,'components':{'schemas':schemas}}
        return Draft202012Validator(schema,format_checker=FormatChecker())
    for schema in schemas.values():
        Draft202012Validator.check_schema(schema)
    for key in re.findall(r'#/components/schemas/(\w+)',json.dumps(api)):
        require(key in schemas, 'missing reference '+key)
    cases={'catalog':'Catalog','error_lookup':'Query','retired':'Error','abstain':'Answer'}
    for v in ('16','17'):
        for key,schema in [('query','Query'),('results','Results'),('answer','Answer')]:
            cases[key+v]=schema
    for case,schema in cases.items():
        data=load(case)
        validator(schema).validate(data)
        if schema=='Results':
            scope_checks(data)
        if schema=='Answer':
            answer_checks(data)
    require(len(cases)==len(list((HERE/'examples').glob('*.json'))),'example coverage')
    for patch in [{'major':'18'},{'product':'other'}]:
        q=load('query16')
        q['scope'].update(patch)
        require(not validator('Query').is_valid(q),'bad scope accepted')
    for patch in [{'text':'23505 private log'},{'notes':'do not send'},{'limit':11}]:
        q=load('error_lookup')
        q.update(patch)
        require(not validator('Query').is_valid(q),'invalid input accepted')
    a=load('answer16')
    a['results']['hits'][0]['url']=load('answer17')['results']['hits'][0]['url']
    expect_failure(lambda: answer_checks(a))
    a=load('answer17')
    a['claims'][0]['evidence']=['absent']
    expect_failure(lambda: answer_checks(a))
    a=load('abstain')
    a['claims']=load('answer16')['claims']
    require(not validator('Answer').is_valid(a),'claims in abstention')
    print('API example schemas and invariants passed for',len(cases),'fixtures')

def check_db():
    db=sqlite3.connect(':memory:')
    db.executescript((HERE/'device.sql').read_text(encoding='utf8'))
    db.execute("INSERT INTO project VALUES ('p','Demo','16','2026-12-18T00:00:00Z')")
    db.commit()
    insert="INSERT INTO decision VALUES ('d','k','p',NULL,'Test','Example?','text','2026-12-18T00:00:00Z')"
    cap="INSERT INTO capture VALUES ('d',?, ?, ?, '2026-12-18T00:00:00Z','Test','merge.returning','supported')"
    def partial():
        with db:
            db.execute(insert)
            db.execute(cap,(0,'17','pg17-fixture'))
            db.execute(cap,(1,'18','invalid'))
    expect_failure(partial,sqlite3.IntegrityError)
    require(db.execute('SELECT count(*) FROM decision').fetchone()[0]==0,'rollback')
    db.execute(insert)
    db.execute(cap,(0,'17','pg17-fixture'))
    h=load('results17')['hits'][0]
    db.execute('INSERT INTO evidence VALUES (?,?,?,?,?,?,?,?,?)',('d',0,h['chunk_id'],h['heading'],h['url'],h['excerpt'],0,h['end_byte'],h['chunk_sha256']))
    db.execute("INSERT INTO note VALUES ('d','personal','2026-12-18T00:00:00Z')")
    db.execute("INSERT INTO collection VALUES ('c','Notes')")
    db.execute("INSERT INTO membership VALUES ('c','d')")
    expect_failure(lambda: db.execute(insert.replace("('d',","('another',")),sqlite3.IntegrityError)
    db.execute('DELETE FROM project')
    require(db.execute('SELECT project_id FROM decision').fetchone()==(None,), 'project deletion')
    db.execute('DELETE FROM decision')
    for table in ['capture','evidence','note','membership']:
        require(not db.execute('SELECT * FROM '+table).fetchall(),'cascade '+table)
    require(not db.execute('PRAGMA foreign_key_check').fetchall(), 'device foreign keys')
    db.close()
    s=sqlite3.connect(':memory:')
    s.executescript((HERE/'server.sql').read_text(encoding='utf8'))
    for v in ['16','17']:
        s.execute('INSERT INTO snapshot VALUES (?,?,?,?,?,?,?,?,?)',('pg'+v,v,'2026-12-18T00:00:00Z','ready','0'*64,'m','t','index'+v,'notice'))
    s.execute("INSERT INTO section VALUES ('pg16','sec16','url','heading',?)",('1'*64,))
    expect_failure(lambda:s.execute("INSERT INTO chunk VALUES ('pg17','c','sec16',0,'body',?,1,0)",('0'*64,)),sqlite3.IntegrityError)
    s.execute("INSERT INTO chunk VALUES ('pg16','c','sec16',0,'body',?,1,0)",('0'*64,))
    expect_failure(lambda:s.execute("INSERT INTO fact VALUES ('pg17','p','supported','c','r')"),sqlite3.IntegrityError)
    require(not s.execute('PRAGMA foreign_key_check').fetchall(),'server foreign keys')
    s.close()
    print('SQLite baselines, rollback, deduplication, scope and cascade checks passed')

def check_docs():
    paths=[p for p in ROOT.rglob('*.md') if not any(x.startswith('.') or x=='node_modules' for x in p.relative_to(ROOT).parts)]
    for doc in paths:
        for link in re.findall(r'\]\(([^)]+)\)',doc.read_text(encoding='utf8')):
            if not link.startswith(('http:','https:','#','mailto:')):
                require((doc.parent/link.split('#')[0]).exists(), str(doc)+' -> '+link)
    def read_ids(path):
        return set(re.findall(r'\bF\d\d\b',(ROOT/'product'/path).read_text(encoding='utf8')))
    ids=read_ids('FEATURES.md')
    require(len(ids)==43 and ids==read_ids('USER_STORIES.md')==read_ids('ACCEPTANCE_CRITERIA.md'),'feature alignment')
    brief_paths=list((ROOT/'product'/'briefs').glob('*.md'))
    require(len(brief_paths)==10 and set.union(*(read_ids(p) for p in brief_paths))==ids,'briefs')
    fixtures=[json.loads(line) for line in (ROOT/'research'/'fixtures'/'questions.jsonl').read_text(encoding='utf8').splitlines()]
    require(len(fixtures)==len({q['id'] for q in fixtures})==18,'starter set')
    require(all(q['split']=='demo' for q in fixtures),'demo tagging')
    print(len(paths),'Markdown documents,',len(ids),'features,',len(fixtures),'demo questions. Internal links passed')

if __name__=='__main__':
    check_api()
    check_db()
    check_docs()
