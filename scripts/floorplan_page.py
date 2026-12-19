"""Собирает 3D-страницу плагина floorplan-to-3d-house для интерьера квартиры.
Запуск из корня репы:  python scripts/floorplan_page.py [project.json] [каталог]
Делает: конвертер → build_page.py → правки страницы (крыша выключена при старте, подписи видов «Кухня-гостиная» и «Прихожая»)."""
import os, subprocess, sys
src = sys.argv[1] if len(sys.argv) > 1 else "examples/kv337/project.json"
out = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else r"C:\Projects\tools\floorplan-run\kv337")
sk = r"C:\Projects\tools\floorplan-to-3d-house\plugins\floorplan-to-3d-house\skills\floorplan-to-3d-house"
env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
subprocess.run(["npx.cmd", "tsx", "scripts/export-floorplan.ts", src, out], check=True, env=env)
subprocess.run([sys.executable, os.path.join(sk, "scripts", "setup_workspace.sh").replace("setup_workspace.sh", "cloud/build_page.py"), "project.json"], cwd=out, check=True, env=env)
for name in ("page.html", "publish.html"):
    f = os.path.join(out, "site3d", name); s = open(f, encoding="utf-8").read()
    s = s.replace("goTo('aerial', true);", "setRoof(false); goTo('aerial', true);", 1)
    s = s.replace(">Street<", ">Кухня-гостиная<").replace(">Garden<", ">Прихожая<").replace(">Interior<", ">Сверху<")
    open(f, "w", encoding="utf-8", newline="\n").write(s)
print("готово:", os.path.join(out, "site3d", "page.html"))
