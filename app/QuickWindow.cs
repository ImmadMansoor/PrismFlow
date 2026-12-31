using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// The tray host and this window share a process. Only Open studio needs Edge.
public sealed class QuickWindow : Form {
    public class KeyInfo { public string label, code; public double x,y,width,height; }
    public class Preset { public string name; public string[] swatches; }
    public class Catalog { public KeyInfo[] keys; public Preset[] presets; public string[] effects; }
    public class Frame { public int[] rgb; public bool moving, calibrated, reactive; }
    public class Keyboard { public string name,id,layout; }
    public class Status { public string state,error; public bool persistInTray; }
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    readonly HttpClient http;
    readonly Action openStudio;
    readonly Func<Task> quit;
    readonly Timer timer = new Timer { Interval=100 };
    readonly ComboBox effects = new ComboBox();
    readonly Label status = new Label(), level = new Label(), caption = new Label();
    readonly Button[] templates = new Button[15];
    readonly Button connect, tray, pause, studio;
    readonly KeyBoard board = new KeyBoard();
    readonly Color accent=Color.FromArgb(179,172,255), ink=Color.FromArgb(17,18,33);
    readonly Color surface=Color.FromArgb(28,31,47);
    Catalog catalog;
    Keyboard current;
    int brightness=85, preset=-1, generation;
    bool playing=true, changing, sending, reading, moving, leaving;
    public bool InTray { get; private set; }
    public bool InStudio { get; private set; }

    Label TextAt(Label l,string text,int x,int y,int width,int size,bool bold){
        l.Text=text; l.AutoSize=false; l.Bounds=new Rectangle(x,y,width,size+17);
        l.Font=new Font("Segoe UI",size,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);
        l.TextAlign=ContentAlignment.MiddleLeft; l.AutoEllipsis=true;
        l.ForeColor=bold?ForeColor:Color.FromArgb(176,184,208);
        Controls.Add(l); return l;
    }
    Button ActionButton(string label,int x,int y,int w,EventHandler action){
        var b=new Button {Text=label,Bounds=new Rectangle(x,y,w,36),BackColor=surface,
            ForeColor=ForeColor,FlatStyle=FlatStyle.Flat,Cursor=Cursors.Hand,UseMnemonic=false};
        b.FlatAppearance.BorderColor=Color.FromArgb(53,58,82);
        b.Click+=action;Controls.Add(b);return b;
    }

    public QuickWindow(HttpClient client,Icon icon,Action open,Func<Task> exit){
        http=client;openStudio=open;quit=exit;
        Text="PrismFlow · Quick controls";Icon=icon;
        StartPosition=FormStartPosition.CenterScreen;FormBorderStyle=FormBorderStyle.FixedSingle;
        MaximizeBox=false;AutoScaleMode=AutoScaleMode.None;
        Font=new Font("Segoe UI",13,FontStyle.Regular,GraphicsUnit.Pixel);
        BackColor=Color.FromArgb(12,14,24);ForeColor=Color.FromArgb(239,241,255);
        AutoScroll=true;ClientSize=new Size(876,Math.Min(628,Screen.PrimaryScreen.WorkingArea.Height-50));
        Controls.Add(new PictureBox {Image=icon.ToBitmap(),Bounds=new Rectangle(23,20,34,34),SizeMode=PictureBoxSizeMode.Zoom});
        TextAt(new Label(),"PrismFlow",65,14,125,22,true);
        TextAt(new Label(),"QUICK CONTROLS",193,21,155,11,false);
        studio=ActionButton("Open studio  ↗",447,17,128,(s,e)=>SwitchToStudio());
        tray=ActionButton("Run in tray",585,17,108,async(s,e)=>await ToTray());
        tray.Enabled=false;
        connect=ActionButton("Connect keyboard",703,17,149,async(s,e)=>await Connect());
        connect.BackColor=accent;connect.ForeColor=ink;
        TextAt(status,"Loading lighting controls…",24,62,828,13,false);
        board.Bounds=new Rectangle(19,97,838,282);Controls.Add(board);
        board.Pressed=async i=>await Hit(i);
        TextAt(new Label(),"Effect",24,392,47,13,true);
        effects.Bounds=new Rectangle(75,394,198,32);effects.DropDownStyle=ComboBoxStyle.DropDownList;
        effects.FlatStyle=FlatStyle.Flat;effects.BackColor=surface;effects.ForeColor=ForeColor;
        effects.Font=new Font("Segoe UI",15,FontStyle.Regular,GraphicsUnit.Pixel);
        effects.SelectedIndexChanged+=async(s,e)=>{if(!changing)await Choose(-1);};
        Controls.Add(effects);
        pause=ActionButton("Pause",286,389,95,async(s,e)=>{playing=!playing;await Apply(false);});
        TextAt(new Label(),"Brightness",550,391,92,13,true);
        ActionButton("−",650,389,47,async(s,e)=>{brightness=Math.Max(0,brightness-5);await Apply(false);}).AccessibleName="Decrease brightness";
        TextAt(level,"85%",701,391,65,14,true).TextAlign=ContentAlignment.MiddleCenter;
        ActionButton("+",772,389,80,async(s,e)=>{brightness=Math.Min(100,brightness+5);await Apply(false);}).AccessibleName="Increase brightness";
        TextAt(new Label(),"Solid templates",24,439,200,15,true);
        TextAt(caption,"Open studio for custom templates, per-key editing and calibration.",240,440,612,12,false).TextAlign=ContentAlignment.MiddleRight;
        for(int i=0;i<templates.Length;i++){
            int n=i;
            var b=ActionButton("",24+i%5*167,477+i/5*43,159,async(s,e)=>await Choose(n));
            b.TextAlign=ContentAlignment.MiddleLeft;b.Padding=new Padding(48,0,0,0);
            b.Paint+=(s,e)=>{
                if(catalog==null)return;
                var sw=catalog.presets[n].swatches;
                for(int j=0;j<sw.Length;j++)using(var brush=new SolidBrush(ColorTranslator.FromHtml(sw[j])))
                    e.Graphics.FillRectangle(brush,11+9*j,11,9,14);
            };
            templates[i]=b;
        }
        timer.Tick+=async(s,e)=>await RefreshDrawing();
        VisibleChanged+=(s,e)=>Schedule();
        Resize+=(s,e)=>Schedule();
        Shown+=async(s,e)=>await Init();
        FormClosing+=(s,e)=>{
            if(leaving)return;
            e.Cancel=true;
            if(InTray)return;
            if(current!=null&&keep){HideToTray();return;}
            leaving=true;timer.Stop();var task=quit();
        };
    }

    async Task<T> Request<T>(string path,object data){
        using(var body=new StringContent(json.Serialize(data),Encoding.UTF8,"application/json"))
        using(var response=await http.PostAsync("http://127.0.0.1:5174/"+path,body)){
            var text=await response.Content.ReadAsStringAsync();
            if(!response.IsSuccessStatusCode)throw new Exception(json.Deserialize<Status>(text).error??"Lighting service unavailable");
            return json.Deserialize<T>(text);
        }
    }
    async Task Init(){
        try{
            catalog=await Request<Catalog>("desktop",new{cmd="catalog"});
            board.keys=catalog.keys;
            changing=true;
            effects.Items.AddRange(catalog.effects);
            for(int i=0;i<templates.Length;i++)templates[i].Text=catalog.presets[i].name;
            changing=false;
            await Choose(Array.FindIndex(catalog.presets,p=>p.name=="Lava ice"));
        }catch(Exception ex){status.Text=ex.Message;}
    }
    void Highlight(){
        for(int i=0;i<templates.Length;i++){
            templates[i].BackColor=i==preset?Color.FromArgb(48,47,81):surface;
            templates[i].FlatAppearance.BorderColor=i==preset?accent:Color.FromArgb(53,58,82);
        }
        level.Text=brightness+"%";
        pause.Text=playing?"Pause":"Resume";
        connect.Text=picker!=null?"Cancel":current==null?"Connect keyboard":"Stop streaming";
        tray.Enabled=current!=null;
    }
    async Task Choose(int index){
        if(catalog==null)return;
        preset=index;
        if(index>=0){
            changing=true;effects.SelectedIndex=5;changing=false;
        }
        playing=true;
        await Apply(false);
    }
    void Schedule(){timer.Enabled=moving&&Visible&&WindowState!=FormWindowState.Minimized&&!leaving;}
    void Draw(Frame f){
        board.SetColors(f.rgb);
        moving=f.moving;
        Schedule();
    }
    async Task RefreshDrawing(){
        if(reading||sending||!moving)return;
        int old=generation;
        reading=true;
        try{
            var f=await Request<Frame>("desktop",new{cmd="frame"});
            if(old==generation&&!leaving)Draw(f);
        }catch(Exception ex){timer.Stop();status.Text=ex.Message;}
        finally{reading=false;}
    }
    async Task Hit(int i){
        if(sending||!playing||!interactive)return;
        int old=++generation;
        try{
            var f=await Request<Frame>("desktop",new{cmd="hit",index=i,id=current==null?null:current.id});
            if(old==generation)Draw(f);
        }catch(Exception ex){status.Text=ex.Message;}
    }
    protected override bool ProcessCmdKey(ref Message msg,Keys key){
        if(picker!=null&&key==Keys.Escape){ClosePicker();return true;}
        if(interactive&&playing&&key>=Keys.A&&key<=Keys.Z&&!effects.DroppedDown){
            int i=Array.FindIndex(board.keys,k=>k.code=="Key"+key);
            if(i>=0){var task=Hit(i);return true;}
        }
        return base.ProcessCmdKey(ref msg,key);
    }
    bool interactive,keep,pending;
    async Task Apply(bool start){
        if(catalog==null)return;
        if(sending){pending=true;return;}
        sending=true;generation++;
        try{
            var f=await Request<Frame>("desktop",new{cmd="apply",effect=effects.SelectedIndex,
                preset,brightness,playing,connect=start,id=current==null?null:current.id});
            Draw(f);interactive=f.reactive;
            status.Text=(current==null?"Preview only   ·   OMEN 4 zones":current.name+(f.calibrated?"   ·   Calibration active":""))+
                "     /     "+(preset<0?effects.Text:templates[preset].Text)+(interactive?"   ·   Type a letter or click a key":"");
        }catch(Exception ex){
            if(start)current=null;
            status.Text=ex.Message;
        }finally{sending=false;Highlight();}
        if(pending){pending=false;await Apply(false);}
    }
    Panel picker;
    void ClosePicker(){
        if(picker==null)return;
        picker.Dispose();picker=null;connect.Text="Connect keyboard";
        status.Text="Preview only   ·   No keyboard connected";
    }
    async Task Connect(){
        if(picker!=null){ClosePicker();return;}
        if(sending||catalog==null)return;
        connect.Enabled=false;
        try{
            if(current!=null){
                var stopped=await Request<Status>("session/stop",new{reason="quick_stop"});
                current=null;keep=false;
                await Apply(false);
                if(stopped.state!="released")status.Text="Release unconfirmed. "+stopped.error;
                return;
            }
            status.Text="Scanning for keyboards…";
            var devices=await Request<Keyboard[]>("desktop",new{cmd="scan"});
            if(devices.Length==0){status.Text="No compatible keyboard found. Check the connection or OpenRGB.";return;}
            picker=new Panel {BackColor=ink,AutoScroll=true,Bounds=new Rectangle(374,59,478,Math.Min(270,devices.Length*45+13))};
            Controls.Add(picker);
            picker.BringToFront();
            int y=8;
            foreach(var d in devices){
                var chosen=d;
                var button=ActionButton("Stream to "+d.name,8,y,442,async(s,e)=>{
                    ClosePicker();
                    current=chosen;keep=false;
                    await Apply(true);
                });
                button.Parent=picker;
                y+=45;
            }
            connect.Text="Cancel";
            status.Text="Choose a keyboard to start streaming.";
            picker.Controls[0].Focus();
        }catch(Exception ex){status.Text=ex.Message;}
        finally{connect.Enabled=true;}
    }
    async Task ToTray(){
        if(current==null||sending)return;
        try{
            var result=await Request<Status>("session/tray",new{enabled=true});
            if(result.state=="streaming"&&result.persistInTray){keep=true;HideToTray();}
        }catch(Exception ex){status.Text=ex.Message;}
    }
    void HideToTray(){InTray=true;Hide();}
    public void Restore(){
        InTray=false;Show();WindowState=FormWindowState.Normal;Activate();
    }
    void SwitchToStudio(){
        if(sending)return;
        InStudio=true;Hide();
        try{openStudio();}
        catch(Exception ex){InStudio=false;Restore();status.Text=ex.Message;}
    }
    public void UpdateStatus(string state,bool run,bool persist){
        if(InStudio||sending||current==null)return;
        if(state=="released"||state=="release_unconfirmed"){
            current=null;keep=false;Highlight();
            status.Text=state=="released"?"Preview only   ·   Keyboard released":"Release unconfirmed. Check keyboard connection.";
        }else if(state=="streaming"){
            keep=persist;
            if(playing!=run){playing=run;var task=Apply(false);}
        }
    }
    protected override void Dispose(bool disposing){
        if(disposing){leaving=true;timer.Dispose();}
        base.Dispose(disposing);
    }
    // One double-buffered drawing surface, no browser, GPU renderer or per-key HWNDs.
    sealed class KeyBoard : Control {
        public KeyInfo[] keys;
        public Action<int> Pressed;
        int[] rgb;
        Rectangle[] bounds;
        readonly Font legends=new Font("Segoe UI",11,FontStyle.Bold,GraphicsUnit.Pixel);
        readonly Font small=new Font("Segoe UI",9,FontStyle.Bold,GraphicsUnit.Pixel);
        public KeyBoard(){
            SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);
            AccessibleName="Keyboard preview";
        }
        public void SetColors(int[] frame){
            rgb=frame;
            if(bounds==null){
                bounds=new Rectangle[keys.Length];
                for(int i=0;i<keys.Length;i++){
                    var k=keys[i];
                    bounds[i]=new Rectangle(16+(int)Math.Round((k.x*19.3-k.width/2)*42),
                        15+(int)Math.Round((k.y*6-k.height/2)*42),(int)Math.Round(k.width*42)-4,(int)k.height*42-7);
                }
            }
            Invalidate();
        }
        protected override void OnMouseDown(MouseEventArgs e){
            if(bounds==null)return;
            for(int i=0;i<bounds.Length;i++)if(bounds[i].Contains(e.Location)){Pressed(i);return;}
        }
        static Color Tint(Color c,int percent,int baseColor){
            return Color.FromArgb(baseColor+c.R*percent/100,baseColor+c.G*percent/100,baseColor+c.B*percent/100);
        }
        static GraphicsPath Shape(Rectangle r,int d){
            var path=new GraphicsPath();
            path.AddArc(r.X,r.Y,d,d,180,90);path.AddArc(r.Right-d,r.Y,d,d,270,90);
            path.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);path.AddArc(r.X,r.Bottom-d,d,d,90,90);
            path.CloseFigure();return path;
        }
        protected override void OnPaint(PaintEventArgs e){
            var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
            var r=new Rectangle(4,2,Width-9,Height-9);
            using(var plate=Shape(r,24))
            using(var gradient=new LinearGradientBrush(r,Color.FromArgb(59,64,80),Color.FromArgb(23,25,39),80f)){
                g.FillPath(gradient,plate);g.DrawPath(Pens.SlateGray,plate);
            }
            using(var well=Shape(new Rectangle(12,11,813,257),13))
            using(var brush=new SolidBrush(Color.FromArgb(7,9,17)))g.FillPath(brush,well);
            if(rgb==null)return;
            for(int i=0;i<bounds.Length;i++){
                var box=bounds[i];var c=Color.FromArgb(rgb[i]|unchecked((int)0xff000000));
                using(var cap=Shape(box,9))
                using(var face=new LinearGradientBrush(box,Tint(c,17,36),Tint(c,10,16),85f))
                using(var edge=new Pen(Tint(c,76,43)))
                using(var side=new SolidBrush(Tint(c,51,15))){
                    g.TranslateTransform(0,3);g.FillPath(side,cap);g.ResetTransform();
                    g.FillPath(face,cap);g.DrawPath(edge,cap);
                }
                string text=keys[i].label;
                TextRenderer.DrawText(g,text,text.Length>=5?small:legends,box,Tint(c,48,130),
                    TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPadding|TextFormatFlags.SingleLine);
                if(text=="F"||text=="J")g.DrawLine(Pens.SlateGray,box.X+14,box.Bottom-5,box.X+23,box.Bottom-5);
            }
        }
        protected override void Dispose(bool disposing){
            if(disposing){legends.Dispose();small.Dispose();}
            base.Dispose(disposing);
        }
    }
}

