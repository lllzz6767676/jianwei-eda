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
            assert not page.locator("svg, canvas, [data-ghost], [data-do=apply], [data-do=commit], [data-do=rotate]").count()
            assert not any(w in content() for w in ['放置','推荐位置','预览','预演','调整坐标','换个位置'])
            assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1")
        def check_theme():
            mode = page.locator('.toggle button[aria-pressed=true]')
            tab = page.locator('nav button[aria-pressed=true]')
            assert mode.evaluate("el=>getComputedStyle(el).backgroundColor") == "rgb(24, 144, 255)"
            assert tab.evaluate("el=>getComputedStyle(el).backgroundColor") == "rgb(230, 247, 255)"
            assert tab.evaluate("el=>getComputedStyle(el,'::after').backgroundColor") == "rgb(24, 144, 255)"
        assert page.locator("#pick option").count()==88
        check_theme()
        assert 'J1' in content() and '沿板边' in content()
        assert "36 件" in page.locator('#summary').inner_text()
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
        print("Offline text-only demo passed: part / net hints, width and avoidances, report / 5 viewports.")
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
