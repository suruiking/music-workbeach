"""MELLOW CLI. Human-readable progress on stderr, JSON only on stdout."""
import argparse
import asyncio
import json
import sys
from pathlib import Path

def main():
    from mellow_agent import Job, batch, run_job, search, projects, import_local_audio
    parser=argparse.ArgumentParser(prog='mellow',description='MELLOW 本地音乐视频工具')
    commands=parser.add_subparsers(dest='command',required=True)
    commands.add_parser('options',help='查看可用参数')
    commands.add_parser('mcp',help='运行 MCP stdio 服务')
    for action,helptext in [('search','搜索曲库并检查关联素材'),('projects','搜索本地工程及工作台备份')]:
        items=commands.add_parser(action,help=helptext)
        items.add_argument('query',nargs='?',default='')
        items.add_argument('--folder')
        items.add_argument('--limit',type=int,choices=range(1,201),metavar='1-200',default=30)
    local=commands.add_parser('import',help='导入本地歌曲（含 NCM），返回可复用 job')
    local.add_argument('audio')
    many=commands.add_parser('batch',help='依次执行 JSON 数组')
    many.add_argument('manifest',type=Path)
    schema=Job.model_json_schema()
    for name,helptext in [('create','导出 MP4'),('preview','导出 PNG 预览')]:
        sub=commands.add_parser(name,help=helptext)
        for key,field in schema['properties'].items():
            spec=field.get('anyOf',[field])[0]
            kwargs=dict(default=argparse.SUPPRESS,help=field.get('description',''))
            if spec.get('type')=='boolean':
                kwargs['action']=argparse.BooleanOptionalAction
            elif spec.get('type') in ('integer','number'):
                kwargs['type']=int if spec['type']=='integer' else float
            if 'enum' in spec:
                kwargs['choices']=spec['enum']
            sub.add_argument('--'+key.replace('_','-'),**kwargs)
    args=vars(parser.parse_args())
    command=args.pop('command')
    if command=='mcp':
        from mellow_mcp import server
        server.run(transport='stdio')
        return 0
    def report(text):
        print(text,file=sys.stderr,flush=True)
    if command=='options':
        result=schema
    elif command=='import':
        result=import_local_audio(args['audio'])
    elif command=='projects':
        result=projects(**args)
    elif command=='search':
        result=search(**args)
    elif command=='batch':
        values=json.loads(args['manifest'].read_text('utf-8-sig'))
        if not isinstance(values,list) or not values:
            raise ValueError('批量文件应为非空 JSON 数组')
        result=asyncio.run(batch([Job.model_validate(v) for v in values],report))
    else:
        result=asyncio.run(run_job(Job(**args),command=='preview',report))
    print(json.dumps(result,ensure_ascii=False))
    return 1 if result.get('failed') else 0


if __name__=='__main__':
    for stream in (sys.stdout,sys.stderr):
        stream.reconfigure(encoding='utf-8')
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
    except Exception as error:
        print(json.dumps({'error':str(error)},ensure_ascii=False))
        sys.exit(1)
