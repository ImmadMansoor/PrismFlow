// Logical laptop keys. Keep physical key codes distinct, including both Enter keys.
// Main rows span 15 units. The four-column pad starts after a narrow gutter.
const main=[
  'Esc F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12 Ins Del',
  '` 1 2 3 4 5 6 7 8 9 0 - = Backspace:2',
  'Tab:1.5 Q W E R T Y U I O P [ ] \\:1.5',
  "Caps:1.8 A S D F G H J K L ; ' Enter:2.2",
  'Shift:2.3 Z X C V B N M , . / Shift:1.7 ↑ End',
  'Ctrl:1.25 Fn Win:1.25 Alt:1.25 Space:5.25 Alt Ctrl ← ↓ →'
]
const usages=[
  [41,58,59,60,61,62,63,64,65,66,67,68,69,73,76],
  [53,30,31,32,33,34,35,36,37,38,39,45,46,42],
  [43,20,26,8,21,23,28,24,12,18,19,47,48,49],
  [57,4,22,7,9,10,11,13,14,15,51,52,40],
  [225,29,27,6,25,5,17,16,54,55,56,229,82,77],
  [224,240,227,226,44,230,228,80,81,79]
]
const special={Esc:'Escape',Ins:'Insert',Del:'Delete',Caps:'CapsLock',Win:'MetaLeft',
  '`':'Backquote','-':'Minus','=':'Equal','[':'BracketLeft',']':'BracketRight','\\':'Backslash',
  ';':'Semicolon',"'":'Quote',',':'Comma','.':'Period','/':'Slash',
  '↑':'ArrowUp','↓':'ArrowDown','←':'ArrowLeft','→':'ArrowRight'}
// First column of each surrounding zone, indexed by row.
const middleStarts=[6,6,6,6,6,4]
const rightStarts=[13,13,12,12,11,7]
export const board=[]
for(const [row,line] of main.entries()){
  let left=0
  for(const [col,item] of line.split(' ').entries()){
    const [label,w='1']=item.split(':'),width=+w
    const code=special[label]||(/^[A-Z]$/.test(label)?'Key'+label:/^\d$/.test(label)?'Digit'+label:
      ['Shift','Alt','Ctrl'].includes(label)?(label==='Ctrl'?'Control':label)+(left<7?'Left':'Right'):label)
    const slot=/^[QWERASDF]$/.test(label)?0:col<middleStarts[row]?1:col<rightStarts[row]?2:3
    board.push({label,code,usage:usages[row][col],width,row,slot,x:(left+width/2)/19.3,y:(row+.5)/6})
    left+=width
  }
}
const pad=[
  ['PrtSc','PrintScreen',70],['Home','Home',74],['PgUp','PageUp',75],['PgDn','PageDown',78],
  ['Num','NumLock',83],['÷','NumpadDivide',84],['×','NumpadMultiply',85],['−','NumpadSubtract',86],
  ['7','Numpad7',95],['8','Numpad8',96],['9','Numpad9',97],['+','NumpadAdd',87,1,2],
  ['4','Numpad4',92],['5','Numpad5',93],['6','Numpad6',94],null,
  ['1','Numpad1',89],['2','Numpad2',90],['3','Numpad3',91],['Enter','NumpadEnter',88,1,2],
  ['0','Numpad0',98,2],null,['.','NumpadDecimal',99]
]
for(const [i,item] of pad.entries()){
  if(!item)continue
  const [label,code,usage,width=1,height=1]=item
  const row=Math.floor(i/4),col=i%4
  board.push({label,code,usage,width,height,row,col,pad:true,slot:3,
    x:(15.3+col+width/2)/19.3,y:(row+height/2)/6})
}

export const zoneNames=['QWER + ASDF','Left surround','Middle','Right + numpad']
export function target(key,layout){
  if(layout==='0')return key.code
  return 'z'+(layout==='omen'?key.slot:Math.min(+layout-1,Math.floor(key.x*+layout)))
}

export function validPaint(p){
  if(!p||!['omen','0','1','2','3','4','5','6','7','8'].includes(p.layout)||
     !p.colors||typeof p.colors!=='object'||Array.isArray(p.colors))return false
  const allowed=new Set(board.map(k=>target(k,p.layout)))
  return Object.entries(p.colors).every(([id,color])=>allowed.has(id)&&
    typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color))
}

// Compile once per edit. Output order is either physical report order or preview order.
export function paintPixels(paint,targets){
  if(!paint)return null
  return targets.map(id=>{
    const color=paint.colors[id]
    return color?[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)):null
  })
}

const aliases=new Map()
const clean=name=>name.toLowerCase().replace(/^key\s+/,'').replace(/[ _]/g,'')
for(const key of board){
  aliases.set(clean(key.code),key.code)
  if(!key.pad)aliases.set(clean(key.label),key.code)
}
for(const [name,code] of Object.entries({leftshift:'ShiftLeft',rightshift:'ShiftRight',
  leftctrl:'ControlLeft',rightctrl:'ControlRight',leftalt:'AltLeft',rightalt:'AltRight',
  numpadplus:'NumpadAdd',numpadminus:'NumpadSubtract',numpadperiod:'NumpadDecimal',numpadnumlock:'NumLock'})){
  aliases.set(name,code)
}

// Prefer explicit identifiers. A one-dimensional LED strip cannot identify keys.
export function deviceKeys(points,{names=[],usages=[],driver}={}){
  const spatial=points.some(([,y])=>y!==points[0][1])
  let approximate=false
  const keyMap=points.map(([x,y],i)=>{
    if(usages.length)return board.find(k=>k.usage===usages[i])?.code??null
    const named=typeof names[i]==='string'&&aliases.get(clean(names[i]))
    if(named)return named
    if(!spatial||(driver==='asus-aura'&&i>=147)||/logo|lightbar|underglow/i.test(names[i]))return null
    approximate=true
    let best=null,dist=Infinity
    for(const key of board){
      const d=((key.x-x)*19.3)**2+((key.y-y)*6)**2
      if(d<dist){best=key.code;dist=d}
    }
    return best
  })
  return {keyMap,approximate}
}

// Target colors only. Brightness and calibration belong to the connected keyboard.
function palette(id,name,left,gaming,middle,right,pad='#ffffff'){
  return {id,name,left,gaming,middle,right,pad}
}
const white='#ffffff'
function padAccent(id,name,color){
  return {...palette(id,name,white,white,white,white,color),padOnly:true}
}
export const templates=[
  palette('emberWhite','Ember white','#ff912e','#ff1939',white,white),
  padAccent('redPad',   'Red pad',   '#ff1939'),
  padAccent('bluePad',  'Blue pad',  '#176aff'),
  padAccent('mintPad',  'Mint pad',  '#00e4a3'),
  padAccent('violetPad','Violet pad','#9045ff'),
  palette('photoGlow', 'Photo glow',  '#ff1939','#ff912e','#9045ff','#176aff','#176aff'),
  palette('snowGlow',  'White edge',  '#ff1939','#ff912e','#9045ff','#176aff'),
  palette('arcticTide','Arctic tide', '#156bff','#51faff','#7141ff','#29bdff'),
  palette('solarFlare','Solar flare', '#ff650e','#ffdf36','#ff1940','#ff8140'),
  palette('mintRush',  'Mint rush',   '#00d995','#c3ff38','#009aff','#00e5e0'),
  palette('neonDusk',  'Neon dusk',   '#a42bff','#00f5ff','#ff2494','#813fff'),
  palette('sakura',    'Sakura',      '#ff5098','#ffcbac','#bd83ff','#ff9ed0'),
  palette('lavaIce',   'Lava ice',    '#ff2b0a','#27ecff','#1461ff','#46beff'),
  palette('deepSpace', 'Deep space',  '#5833cf','#ffaa20','#00bfdb','#2265ee'),
  palette('acidLime',  'Acid lime',   '#acff0e','#ff209a','#00d974','#baff51')
]

export function template(layout,style=templates.find(t=>t.id==='photoGlow')){
  const {left,gaming,middle,right,pad}=style
  if(layout==='omen')return {z0:gaming,z1:left,z2:middle,z3:pad}
  if(layout==='0'){
    const main=[gaming,left,middle,right]
    return Object.fromEntries(board.map(k=>{
      const onPad=k.pad&&(!style.padOnly||k.row>0)
      return [k.code,onPad?pad:main[k.slot]]
    }))
  }
  const stops=[left,gaming,middle,pad]
  const colors={}
  for(let i=0;i<+layout;i++){
    colors['z'+i]=style.padOnly?(i===+layout-1?pad:white):stops[Math.round(i*3/Math.max(1,+layout-1))]
  }
  return colors
}
