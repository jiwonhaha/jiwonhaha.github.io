"""Prepare a fresh checkout of jiwonhaha/Swaperty for a static portfolio build.

From the portfolio root, give this script the upstream frontend directory
(reference commit af2119c988534ee2b7ff4a3c4a7a063515e529c7). In that directory run
npm ci --legacy-peer-deps, then PUBLIC_URL=/swaperty GENERATE_SOURCEMAP=false npm run build.
Copy build/index.html, build/static and the referenced public icons into swaperty/.
"""
import os
import re
import shutil
import sys
from pathlib import Path

frontend = Path(sys.argv[1]).resolve()
src = frontend / 'src'
overlay = Path(__file__).resolve().parent

# Keep the portfolio link available on every route in the demo.
template = frontend / 'public/index.html'
html = template.read_text().replace('href="%PUBLIC_URL%/logo.ico"',
                                    'type="image/svg+xml" href="../resources/favicon.svg?v=wide-cut"')
template.write_text(html.replace('<div id="root">',
                                 (overlay / 'portfolio-nav.html').read_text() + '<div id="root">'))

def change(file, before, after):
    path = src / file
    text = path.read_text()
    if before not in text:
        raise ValueError(f'Expected original source in {file}')
    path.write_text(text.replace(before, after))

for file in src.rglob('*.js'):
    contents = file.read_text()
    if 'import axios from "axios"' in contents:
        relative = os.path.relpath(src / 'demoApi', file.parent)
        contents = contents.replace('import axios from "axios"', f'import axios from "{relative}"')
    for var in ('house', 'houses'):
        contents = contents.replace('{`http://127.0.0.1:8000${' + var + '.image}`}', '{' + var + '.image}')
    if contents != file.read_text():
        file.write_text(contents)

for name in ['demoApi.js', 'DemoAuth.js']:
    shutil.copyfile(overlay / name, src / name)
(src / 'Auth/authentication/AuthContext.js').write_text("export { default, AuthProvider } from '../../DemoAuth';\n")
change('index.js', 'BrowserRouter', 'HashRouter')
change('components/layout/Search.js', 'if(province', 'e.preventDefault();\n    if(province')
change('pages/SignIn.js', 'name="username"', 'name="username" defaultValue="guest@swaperty.example"')
change('pages/SignIn.js', 'name="password"', 'name="password" defaultValue="swaperty"')
change('pages/SignIn.js', '<button onClick=', '<button type="button" onClick=')
change('pages/RegisterHouse.js', 'form_data.append("image", image, image.name);', 'if (image instanceof File) form_data.append("image", image, image.name);')
change('pages/RequestSend.js', '.catch((err) => console.log(err))', '.catch((err) => window.alert(err.message))')

# The original two writes are a single request in the local transport.
page = src / 'pages/RequestSend.js'
text = page.read_text()
start = text.index('      .then(\n        console.log("put")')
end = text.index('      .then((res)', start)
page.write_text(text[:start] + text[end:])

# Direct links to account screens must survive refresh and signed-out visits.
change('App.js', 'import { Route, Routes }', 'import { useContext } from "react";\nimport AuthContext from "./Auth/authentication/AuthContext";\nimport { Navigate, Route, Routes }')
change('App.js', 'function App() {', '''function AccountScreen({children}) {
  const {user} = useContext(AuthContext);
  return user ? children : <Navigate to="/signIn" replace />;
}

function App() {''')
for page in ['MyAccountPage', 'RegisterHouse', 'RequestSendPage', 'UpdateHousePage', 'RequestViewPage']:
    path = src / 'App.js'
    text = path.read_text()
    path.write_text(re.sub(r'element=\{(<' + page + r'\s*/>)\}', r'element={<AccountScreen>\1</AccountScreen>}', text))
