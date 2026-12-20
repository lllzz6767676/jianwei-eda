"""Browser smoke test for the self-contained offline demo. Needs Playwright and Edge."""
from pathlib import Path
import json
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
errors = []
requests = []
with sync_playwright() as engine:
    browser = engine.chromium.launch_persistent_context(user_data_dir="", channel="msedge", headless=True,
        args=["--disable-gpu", "--no-first-run", "--no-default-browser-check"])
    try:
        page = browser.new_page()
        page.set_default_timeout(4500)
        page.set_viewport_size({"width": 1366, "height": 900})
        page.on("pageerror", lambda error: errors.append(error.message))
        page.on("request", lambda r: requests.append(r.url) if r.url.startswith("http") else None)
        page.goto((root/"dist"/"jianwei-pcb-demo.html").as_uri())
        def click(action):
            page.locator("[data-do='"+action+"']:visible").first.click()
        def tab(name):
            page.locator("[data-tab='"+name+"']").click()
        def content():
            return page.locator("#work").inner_text()
        def pick(key):
            page.select_option("#pick",key)
        def check_readonly():
            assert not page.locator("main svg, main canvas, [data-ghost], [data-do=apply], [data-do=commit], [data-do=rotate]").count()
            assert not any(w in content() for w in ['放置','推荐位置','预览','预演','调整坐标','换个位置'])
            assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1")
            assert page.evaluate("document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth+1")
        def check_theme():
            mode = page.locator('.toggle button[aria-pressed=true]')
            tab = page.locator('nav button[aria-pressed=true]')
            assert mode.evaluate("el=>getComputedStyle(el).backgroundColor") == "rgb(24, 144, 255)"
            assert tab.evaluate("el=>getComputedStyle(el).backgroundColor") == "rgb(230, 247, 255)"
            assert tab.evaluate("el=>getComputedStyle(el,'::after').backgroundColor") == "rgb(24, 144, 255)"
        assert page.locator("#pick option").count()==88
        check_theme()
        assert 'U1' in content() and '主控' in content()
        assert "36 件" in page.locator('#summary').inner_text()
        page.locator('#planBtn').click()
        assert '14.28 mm' in page.locator('#plan').inner_text()
        page.locator('#plan button.issue').filter(has_text='C5 到 U1.7').click()
        assert '复位滤波电容' in content() and page.locator('#plan').is_hidden()
        assert page.locator('#board').is_visible()
        board=json.loads((root/'examples/stm32.json').read_text(encoding='utf-8'))
        def click_world(x,y):
            # Real mouse coordinates. Exercise canvas hit-testing, not the panel shortcut.
            rect=page.locator('#board').bounding_box()
            z=min((rect['width']-73)/2140,(rect['height']-83)/940)
            page.mouse.click(rect['x']+(rect['width']+19)/2+(x-2100)*z,rect['y']+(rect['height']+19)/2-y*z)
            page.wait_for_timeout(55)
        click_world(2575,120)
        assert "X1" in content() and "负载电容" in content(),content()
        click_world(1785,-141.46)
        assert 'C5.2' in content() and 'U1.7' in content() and '14.28 mm' in content(),content()
        page.locator('button[data-do=compare]').filter(has_text='SW1.2').click()
        assert 'SW1.2' in page.locator('.compare').inner_text()
        page.locator('.compare button').click()
        assert 'SW1.2' in page.locator('#object').inner_text()
        click_world(2271.355,140.271)
        assert 'U1.7' in page.locator('#object').inner_text()
        for num in [6,8,3]:
            pad=next(t for t in next(p for p in board['parts'] if p['ref']=='USB1')['pads'] if t['num']==str(num))
            click_world(pad['x'],pad['y'])
            assert 'USB1.'+str(num) in page.locator('#object').inner_text(),content()
            assert ('未分配网络' in content())==(num==3)
        page.locator('[data-view=locate]').click()
        page.wait_for_function("document.querySelector('#scale').textContent!=='100%'")
        page.locator('[data-view=fit]').click()
        page.wait_for_function("document.querySelector('#scale').textContent==='100%'")
        page.locator('[data-layer="2"]').click()
        assert page.locator('[data-layer="2"]').get_attribute('aria-pressed')=='false'
        page.locator('[data-layer="2"]').click()
        page.locator('#search').fill('R14')
        page.locator('#items button').filter(has_text='R14').click()
        assert '串在 PC13 和 GND' in content()
        page.locator('[data-list=nets]').click()
        page.locator('#search').fill('NRST')
        page.locator('#items button').first.click()
        assert 'NRST' in content()
        pick('pe32')
        page.locator('#padFilter').fill('U1.33')
        assert page.locator('.pin').count()==1
        page.locator('.pin').click()
        assert 'USB_D-_PA11' in content()
        page.locator('[data-board=blank]').click()
        assert 'J1' in content() and '沿板边' in content() and '板框外' in content()
        page.locator('#planBtn').click()
        assert '待定位 36 件' in page.locator('#plan').inner_text()
        page.locator('#plan button[data-key=e33]').click()
        assert 'USB1' in content()
        pick('pe33')
        assert '板边' in content() and '开口朝外' in content() and '排针' in content()
        tab('net')
        assert 'USB_D+' in content() and 'USB_D-' in content() and '地缝' in content()
        tab('part')
        assert 'USB1' in content()
        pick("pe4")
        assert "U1 的 7 脚" in content() and "SWCLK" in content()
        click("net")
        assert 'NRST' in content() and '复位' in content()
        for w in (320,390,740,1024,1440):
            page.set_viewport_size(dict(width=w,height=820))
            for key in ('pe32','pe33','pe4','nOSC_IN','n3V3','nUSB_D+_PA12'):
                pick(key)
                check_readonly()
        if len(sys.argv)>1:
            page.set_input_files('#file',str(Path(sys.argv[1]).resolve()))
            page.wait_for_function("document.getElementById('project').textContent.includes('PCB1_1')")
            assert page.locator('#pick option').count()==88
        page.locator('[data-mode="1"]').click()
        if len(sys.argv)>1:
            pick("pe6")
            assert "0.74 mm" in content() and "2.17 mm" in content() and "2.55 mm" in content()
        pick("n3V3")
        assert "不同网络" in content()
        if len(sys.argv)>1:
            assert "10～15 mil" in content()
        page.locator('summary').filter(has_text="单段铜线压降估算").click()
        for i,value in enumerate(["1","50","35","0.25","50"]):
            page.locator('[data-calc="'+str(i)+'"]').fill(value)
        assert "98.52" in content()
        with page.expect_download() as event:
            click("report")
        assert "3V3" in Path(event.value.path()).read_text(encoding="utf-8-sig")
        check_readonly()
        print("Board canvas passed: click / pad ID / same-net / compare / zoom / layers / search / blank / report / 5 viewports.")
        # Exercise the actual packaged iframe with an in-memory EDA bus.
        # Never load a project in the user's interactive desktop.
        manifest=json.loads((root/'extension.json').read_text(encoding='utf-8'))
        package=root/'dist'/f"{manifest['name']}_v{manifest['version']}.eext"
        with TemporaryDirectory(dir=root/'build') as temp:
            with ZipFile(package) as z:
                (Path(temp)/'index.html').write_bytes(z.read('iframe/index.html'))
            page.add_init_script("""window.sent=[];
                window.eda={sys_MessageBus:{
                  publish:(topic,message)=>window.sent.push({topic,...message}),
                  subscribe:(topic,fn)=>{if(topic==="jianwei-pcb:view")window.receive=fn;return {cancel(){}}}
                }}""")
            page.set_viewport_size(dict(width=410,height=805))
            page.goto((Path(temp)/'index.html').as_uri())
            assert page.evaluate("sent[0].topic==='jianwei-pcb:request' && sent[0].type==='ready'")
            board=json.loads((root/'examples/stm32.json').read_text(encoding='utf-8'))
            page.evaluate("board=>receive({type:'sync',token:'first',board,expert:false,undo:false})",board)
            page.evaluate("receive({type:'focus',token:'first',target:{id:'e6'}})")
            assert "C7" in content()
            check_readonly()
            check_theme()
            page.screenshot(path=root/'build'/f"panel-v{manifest['version']}.png")
            page.locator('[data-do=pad][data-key="e6e16"]').click()
            assert 'C7.2' in content() and '2.17 mm' in content()
            click('locate')
            assert page.evaluate("sent.at(-1).target.pad==='e6e16' && sent.at(-1).target.id==='e6' && sent.at(-1).token==='first'")
            page.locator('#reverse').click()
            assert page.evaluate("sent.at(-1).type==='reverse' && sent.at(-1).pad==='e6e16'")
            def focus_pin(key,net):
                page.evaluate("([pad,net])=>receive({type:'focus',token:'first',target:{pad,net}})",[key,net])
            focus_pin('e33e42','USB_D+_PA12')
            assert 'USB1.6' in page.locator('#object').inner_text()
            focus_pin('e33e44','USB_D+_PA12')
            assert 'USB1.8' in page.locator('#object').inner_text()
            assert 'USB1.8' in page.locator('#reverse').inner_text()
            focus_pin('e33e39','')
            assert '未分配网络' in content() and not page.locator('#reverse').is_visible()
            focus_pin('e4e16','NRST')
            page.evaluate("board=>{board.parts.find(p=>p.ref==='C5').pads[0].net='3V3';receive({type:'sync',board,expert:false,token:'revised'});}",board)
            assert '焊盘网络已变化' in page.locator('#message').inner_text() and '3V3' in page.locator('#reverse').inner_text()
            page.evaluate("receive({type:'focus',token:'first',target:{net:'NRST',pad:'e4e16'}})")
            assert '3V3' in page.locator('#reverse').inner_text()
            page.evaluate("board=>receive({type:'sync',token:'first',board,expert:false,first:true})",board)
            page.evaluate("receive({type:'focus',token:'first',target:{net:'USB_D+_PA12'}})")
            assert "USB_D-_PA11" in content() and "X1" in content() and "X2" in content()
            assert page.locator('[data-tab=net]').get_attribute('aria-pressed')=='true'
            page.evaluate("receive({type:'focus',token:'old',target:{id:'e4'}})")
            assert 'USB_D+_PA12' in content()
            page.set_viewport_size(dict(width=400,height=514))
            page.evaluate("receive({type:'focus',token:'first',target:{net:'NRST',snap:true}})")
            assert '起线参考' in content() and 'C5.2' in content() and 'SWCLK' in content()
            assert page.locator('#pick').input_value()=='nNRST'
            assert page.locator('#info .line').last.bounding_box()['y']<450
            page.locator('#more summary').first.click()
            page.evaluate("receive({type:'focus',token:'first',target:{net:'NRST',snap:true}})")
            assert page.locator('#more details').first.evaluate('(e)=>e.open')
            page.evaluate("receive({type:'focus',token:'first',target:{net:'OSC_OUT',snap:true}})")
            assert 'X1.3' in content() and 'C12' in content() and 'C5.2' not in content()
            page.evaluate("receive({type:'focus',token:'first',target:{net:'OSC_OUT'}})")
            assert '起线参考' not in content() and '晶振网络' in content()
            pick('nUSB_D+_PA12')
            assert page.evaluate("sent.at(-1).type==='manual'")
            page.set_viewport_size(dict(width=410,height=805))
            page.locator('[data-mode="1"]').click()
            click('highlight')
            assert page.evaluate("sent.at(-1).type==='highlight' && sent.at(-1).target.net==='USB_D+_PA12'")
            page.evaluate("receive({type:'focus',token:'first',target:{id:'e33'}})")
            assert "USB1" in content()
            click('locate')
            assert page.evaluate("sent.at(-1).type==='locate' && sent.at(-1).target.id==='e33'")
            assert page.evaluate("!sent.some(m=>m.type==='place'||m.type==='undo')")
            check_readonly()
            page.evaluate("receive({type:'stale',text:'切换了板图'})")
            assert page.locator('#work').is_hidden()
            click('refresh')
            assert page.evaluate("sent.at(-1).type==='refresh'")
            page.goto('about:blank')
        assert not errors, errors
        assert not requests, requests
        print("Packaged panel passed: read-only focus, highlights, stale document, no network requests.")
    finally:
        browser.close()
