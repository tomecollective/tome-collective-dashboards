# Makes the four fonts the share images use: one weight each, Latin letters only.
import json, sys, os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools import subset
src, out = sys.argv[1], sys.argv[2]
LATIN = list(range(0x20,0x7f))+list(range(0xa0,0x250))+list(range(0x1e00,0x1f00))+[0x2019,0xb7]
def rename(f, fam, w):
    n=f['name']; keep=[x for x in n.names if x.nameID in (0,13,14)]; n.names=keep
    for i,s in ((1,fam),(2,'Regular'),(3,f'{fam} {w}'),(4,f'{fam} {w}'),(6,f'{fam}-{w}'.replace(' ','')),(16,fam),(17,str(w))): n.setName(s,i,3,1,0x409); n.setName(s,i,1,0,0)
    f['OS/2'].usWeightClass=w
W={}
for key,path,fam,w in (('t',f'{src}/f1.woff2','Tome Titan',400),('f5',f'{src}/f2.woff2','Tome Fredoka',500),('f6',f'{src}/f2.woff2','Tome Fredoka',600),('m','/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf','Tome Mono',400)):
    f=TTFont(path)
    if 'fvar' in f:
        ax={a.axisTag:(w if a.axisTag=='wght' else a.defaultValue) for a in f['fvar'].axes}; print(path,ax); f=instantiateVariableFont(f,ax)
    f.flavor=None
    lic=[str(n) for n in f['name'].names if n.nameID in (0,13)][:2]; 
    o=subset.Options(); o.hinting=False; o.layout_features=['kern','mark','ccmp','liga']; o.name_IDs=['*']
    s=subset.Subsetter(o); s.populate(unicodes=LATIN); s.subset(f); rename(f,fam,w)
    f.save(f'{out}/{key}.bin'); c=f.getBestCmap(); u=f['head'].unitsPerEm
    W[key]={'n':len(c),'w':[round(f['hmtx'][c[i]][0]/u*1000) if i in c else 600 for i in range(0x20,0x7f)]}; print(key,os.path.getsize(f'{out}/{key}.bin'),len(c),f['hhea'].ascent/u,f['hhea'].descent/u)
json.dump(W,open(f'{out}/widths.json','w'))
