"""Offline validation of the translation adapter and its error paths."""
import os
import sys
import io
import json
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import lyrics_service as service

def stub(mapping):
    choice={'finish_reason':'stop','message':{'content':json.dumps(mapping)}}
    return io.BytesIO(json.dumps({'choices':[choice]}).encode())

with patch.dict(os.environ,{'DEEPSEEK_API_KEY':''}):
    assert service.translate(['test'])[0]==503
with patch.dict(os.environ,{'DEEPSEEK_API_KEY':'mock-only'}), patch.object(service.urllib.request,'urlopen') as call:
    assert service.translate([])[0]==400
    call.return_value=stub({'1':'乙','0':'甲'})
    assert service.translate(['A','B'])==(200,{'translations':['甲','乙']})
    for obj in ({'0':'缺行'},{'1':'跳行','0':'[00:04]错误'},[],{'0':'空行','1':''}):
        call.return_value=stub(obj)
        assert service.translate(['A','B'])[0]==502
    call.side_effect=TimeoutError()
    assert service.translate(['A'])[0]==502
print('translation client checks passed')
