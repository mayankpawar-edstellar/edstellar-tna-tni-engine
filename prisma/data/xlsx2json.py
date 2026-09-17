import sys, zipfile, re, json
import xml.etree.ElementTree as ET
NS='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
path=sys.argv[1]; out_path=sys.argv[2]
z=zipfile.ZipFile(path)
shared=[]
_ss='xl/sharedStrings.xml'
if _ss in z.namelist():
    root=ET.fromstring(z.read(_ss))
else:
    root=[]
for si in root:
    shared.append(''.join(t.text or '' for t in si.iter(NS+'t')))
def colnum(ref):
    m=re.match(r'([A-Z]+)',ref); s=m.group(1); n=0
    for ch in s: n=n*26+(ord(ch)-64)
    return n-1
def read_sheet(fn):
    data=z.read('xl/worksheets/'+fn)
    root=ET.fromstring(data); sd=root.find(NS+'sheetData')
    rows=[]
    for row in sd.findall(NS+'row'):
        cells={}
        for c in row.findall(NS+'c'):
            ref=c.get('r'); t=c.get('t'); v=c.find(NS+'v'); isv=c.find(NS+'is')
            val=''
            if t=='s' and v is not None: val=shared[int(v.text)]
            elif t=='inlineStr' and isv is not None: val=''.join(x.text or '' for x in isv.iter(NS+'t'))
            elif v is not None: val=v.text
            cells[colnum(ref)]=val
        maxc=max(cells) if cells else -1
        rows.append([cells.get(k,'') for k in range(maxc+1)])
    if not rows: return []
    hdr=rows[0]
    objs=[]
    for r in rows[1:]:
        if all((x=='' for x in r)): continue
        objs.append({hdr[i]: (r[i] if i<len(r) else '') for i in range(len(hdr))})
    return objs
sheets={
 'employees':'sheet2.xml','skillsMaster':'sheet4.xml','roleSkills':'sheet5.xml',
 'employeeSkills':'sheet6.xml','competencyMaster':'sheet7.xml','roleCompetency':'sheet8.xml',
 'employeeCompetencies':'sheet9.xml',
}
result={k:read_sheet(v) for k,v in sheets.items()}
with open(out_path,'w') as f: json.dump(result,f)
for k,v in result.items(): print(k, len(v))
