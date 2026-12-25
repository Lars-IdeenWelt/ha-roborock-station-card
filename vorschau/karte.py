"""Erzeugt Beispielkarten mit dem echten Parser (vacuum-map-parser-roborock), erfundener Grundriss."""
import json, random, sys, os
from vacuum_map_parser_base.config.color import ColorsPalette, SupportedColor as C
from vacuum_map_parser_base.config.image_config import ImageConfig
from vacuum_map_parser_base.config.size import Size, Sizes
from vacuum_map_parser_roborock.image_parser import RoborockImageParser
from PIL import ImageDraw
out = os.path.dirname(os.path.abspath(__file__)); random.seed(4)
W, H = 190, 150; g = [[0]*W for _ in range(H)]
def rect(x0,y0,x1,y1,v):
    for y in range(y0,y1+1):
        for x in range(x0,x1+1): g[y][x]=v
R = {16:(20,14,76,62),17:(78,14,104,48),18:(106,14,164,62),19:(20,64,164,80),20:(20,82,104,132),21:(106,82,164,132)}
rect(18,12,166,134,1)
for i,r in R.items(): rect(*r, i<<3|7)
rect(78,50,104,63,19<<3|7)
for x,y,v in ((50,63,16),(90,49,17),(130,63,18),(60,81,20),(135,81,21)): rect(x,y,x+9,y,v<<3|7)
for a in ((24,16,44,30),(130,14,160,34),(24,104,34,128),(150,100,163,122)): # Möbel
    rect(*a,0)
    for x in range(a[0],a[2]+1): g[a[3]][x]=1
for _ in range(260):  # Rauschen wie bei echten Karten
    x,y=random.randint(20,164),random.randint(14,132)
    if g[y][x]&7==7: g[y][x]=random.choice((0,1,g[y][x]&~7))
carpet={(H-1-y)*W+x for y in range(94,118) for x in range(48,84)}
raw=bytes(v for row in reversed(g) for v in row)
pal=ColorsPalette({C.MAP_OUTSIDE:(0,0,0,0)}); S=4
pts=[]
for i,(a,b,c,d) in R.items():
    k=[(x,y) for y in range(b+2,d-1) for x in range(a+2,c-1) if g[y][x]==i<<3|7]; pts+=[[i,*p] for p in random.sample(k,12)]
json.dump(pts,open(f"{out}/karte.json","w"))
for n in (0,1):
    im,_=RoborockImageParser(pal,ImageConfig(scale=S)).parse(raw,W,H,carpet)
    d=ImageDraw.Draw(im,"RGBA"); m=lambda p:[(x*S,y*S) for x,y in p]
    if n:
        p=[(158,72),(139,72),(139,86)]
        for k,y in enumerate(range(86,130,5)): p+=[(110,y),(146,y)][::1 if k%2 else -1]
        d.line(m(p),fill=pal.get_color(C.PATH),width=S)
        p=[(130,72),(64,72),(64,88)]
        for k,x in enumerate(range(100,56,-5)): p+=[(x,86),(x,128)][::-1 if k%2 else 1]
        d.line(m(p),fill=pal.get_color(C.PATH),width=S); q=p[-1]
    else: q=(156,72)
    d.ellipse([160*S-24,72*S-24,160*S+24,72*S+24],fill=(0x66,0xFE,0xDA,0x7F))
    x,y=q; d.ellipse([x*S-24,y*S-24,x*S+24,y*S+24],fill=(255,255,255),outline=(0,0,0)); d.ellipse([x*S-10,y*S-10,x*S+10,y*S+10],outline=(0,0,0))
    im.save(f"{out}/karte-{n}.png")
