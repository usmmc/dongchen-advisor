"""Synchronous provider boundary. Call from a worker for background enrichment."""
import json
import math
import re
import struct
from array import array
from urllib.parse import urlencode, urlsplit
from zlib import crc32

import httpx

from core import config, cost

LOCAL_DIM = 192
LOCAL_MODEL = 'local-hash-192'


def pack_vector(vec):
    return struct.pack(f'<{len(vec)}f', *vec)


def unpack_vector(blob):
    if not blob or len(blob)%4:
        return []
    return list(struct.unpack(f'<{len(blob)//4}f',blob))


def cosine_similarity(a,b):
    if not a or len(a)!=len(b):
        return 0.0
    denom=math.hypot(*a)*math.hypot(*b)
    if not denom or not math.isfinite(denom):
        return 0.0
    return max(-1.,min(1.,sum(x*y for x,y in zip(a,b))/denom))


def tokens(text):
    for word in re.findall(r'[a-z0-9_]+|[\u3400-\u9fff]+',text.lower()):
        if word.isascii():
            yield word
        else:
            yield from word
            for i in range(len(word)-1):
                yield word[i:i+2]


def local_vector(text):
    values=array('f',[0])*LOCAL_DIM
    for token in tokens(text):
        h=crc32(token.encode())
        values[h%LOCAL_DIM]+=1 if h & 0x80000000 else -1
    norm=math.hypot(*values) or 1
    return array('f',(x/norm for x in values)).tolist()


def _slot(name):
    prefix='MEMORY_'+name.upper()+'_'
    url,model,key=[(config.env.get(prefix+k) or '').strip() for k in ('URL','MODEL','API_KEY')]
    if name=='embed':
        base='https://api.minimaxi.com/v1/embeddings'
        if config.minimax_group_id():
            base+='?'+urlencode({'GroupId':config.minimax_group_id()})
        default='embo-01'
        secret=config.minimax_api_key()
    elif name=='deep':
        base,default,secret,_=_slot('fast')
    else:
        base,default,secret=config.minimax_chat_url(),config.minimax_chat_model(),config.minimax_api_key()
    # Never forward a default provider's token to a custom host.
    inherited = key or ('' if url else secret)
    return url or base, model or default, inherited, bool(url or (name=='deep' and config.env.get('MEMORY_FAST_URL')))


def router_status():
    result={}
    for name in ('embed','fast','deep'):
        url,model,key,custom=_slot(name)
        result[name]={'configured':bool(key or custom),'provider':urlsplit(url).hostname,
                      'model':model,'api_key_hint':config.mask_secret(key)}
    return result


def _request(url,key,payload,client):
    if not cost.allowed('memory_llm',payload.get('max_tokens',1)):
        return None
    if client is None:
        response=httpx.post(url,headers={'Authorization':'Bearer '+key} if key else {},json=payload,timeout=12.)
    else:
        response=client.post(url,headers={'Authorization':'Bearer '+key} if key else {},json=payload,timeout=12.)
    if response.status_code>=400:
        return None
    body=response.json()
    if (body.get('base_resp') or {}).get('status_code'):
        return None
    cost.record('memory_llm',int((body.get('usage') or {}).get('total_tokens') or 1))
    return body


def embed_texts(texts,mode='db',client=None):
    try:
        url,model,key,custom=_slot('embed')
        if texts and (key or custom):
            payload={'model':model,'input':texts} if custom else {'model':model,'type':mode,'texts':texts}
            body=_request(url,key,payload,client)
            if body:
                vectors=[entry['embedding'] for entry in body['data']] if custom else body['vectors']
                vectors=[array('f',v).tolist() for v in vectors]
                if len(vectors)==len(texts) and all(v and len(v)==len(vectors[0]) and math.isfinite(math.hypot(*v)) for v in vectors):
                    return vectors,model
    except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError):
        return [local_vector(t) for t in texts],LOCAL_MODEL
    return [local_vector(t) for t in texts],LOCAL_MODEL


def _thinking_rejected(response, body, thinking_sent):
    if not thinking_sent:
        return False
    if response.status_code == 400:
        return True
    base = body.get('base_resp') if isinstance(body, dict) else None
    if not isinstance(base, dict) or base.get('status_code') in (None, 0):
        return False
    detail = str(base.get('status_msg') or '').lower()
    return any(word in detail for word in ('thinking', 'unknown', 'invalid'))


def _post_json(url, key, payload, client):
    headers = {'Authorization': 'Bearer '+key} if key else {}
    if client is None:
        return httpx.post(url,headers=headers,json=payload,timeout=12.)
    return client.post(url,headers=headers,json=payload,timeout=12.)


def complete_json(system_prompt,user_prompt,slot='fast',max_tokens=None,client=None):
    try:
        url,model,key,custom=_slot(slot)
        if not key and not custom:
            return None
        default_tokens = 1400 if slot == 'fast' else 2600 if slot == 'deep' else 1400
        token_limit = max(default_tokens, int(max_tokens)) if max_tokens is not None else default_tokens
        payload={'model':model,'max_tokens':token_limit,'messages':[{'role':'system','content':system_prompt},{'role':'user','content':user_prompt}]}
        thinking_sent = slot == 'fast' and model.lower().startswith('minimax')
        if thinking_sent:
            payload['thinking'] = {'type': 'disabled'}
        if not cost.allowed('memory_llm', token_limit):
            return None
        response = _post_json(url,key,payload,client)
        try:
            body = response.json()
        except ValueError:
            body = {}
        if thinking_sent and _thinking_rejected(response, body, True):
            payload.pop('thinking', None)
            response = _post_json(url,key,payload,client)
            try:
                body = response.json()
            except ValueError:
                body = {}
        if response.status_code >= 400 or not isinstance(body, dict):
            return None
        base = body.get('base_resp') or {}
        if base.get('status_code') not in (None, 0):
            return None
        cost.record('memory_llm',int((body.get('usage') or {}).get('total_tokens') or 1))
        raw=body['choices'][0]['message']['content'].strip()
        raw = re.sub(r'<think\b[^>]*>.*?(?:</think\s*>|$)', '', raw, flags=re.IGNORECASE | re.DOTALL)
        raw = re.sub(r'^```(?:json)?\s*|\s*```$','',raw,flags=re.IGNORECASE)
        result=json.loads(raw)
        return result if isinstance(result,dict) else None
    except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError):
        return None
