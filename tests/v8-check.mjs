// Offline contracts and host checks. The optional real WP-CLI fixture is run separately.
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const php=process.env.FXV_LINT_PHP||'php'
const python=process.env.FXV_TEST_PYTHON||(process.platform==='win32'?'python':'python3')
const cwd=fileURLToPath(new URL('../',import.meta.url))
for(const [program,...args] of [
 [process.execPath,'--test','tests/v8.test.mjs'],
 [php,'tests/v8-compat.php'],
 [php,'tests/v8-binding.php'],
 [python,'-m','unittest','discover','-s','host']
])execFileSync(program,args,{cwd,stdio:'inherit',windowsHide:true})
