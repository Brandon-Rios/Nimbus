// Keep the runtime tree usable on hosts without development dependencies.
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const check = process.argv.includes('--check');
const project = ts.getParsedCommandLineOfConfigFile('tsconfig.json', {}, {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic(d) { throw Error(String(d.messageText)); },
});
if (!project) throw Error('Missing tsconfig.json');
const program = ts.createProgram(project.fileNames, project.options);
const diagnostics = [...project.errors, ...ts.getPreEmitDiagnostics(program)];
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: s => s, getCurrentDirectory: process.cwd, getNewLine: () => '\n'
  }));
  process.exit(1);
}

const outputs = new Set<string>();
for (const file of project.fileNames) {
  const source = path.relative(process.cwd(), file).split(path.sep).join('/');
  if (!source.startsWith('src/') || source.endsWith('.d.ts')) continue;
  const target = source.slice(4).replace(/ts$/, 'js');
  outputs.add(target);
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { target: project.options.target, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true, newLine: ts.NewLineKind.LineFeed }
  });
  // Executable scripts must keep the interpreter directive on the first line.
  const offset = outputText.startsWith('#!') ? outputText.indexOf('\n') + 1 : 0;
  const banner = '// Generated from ' + source + ' by npm run build. Edit the TypeScript source.\n';
  const js = outputText.slice(0, offset) + banner + outputText.slice(offset);
  if (fs.existsSync(target) && fs.readFileSync(target, 'utf8').replaceAll('\r\n','\n') === js) continue;
  if (check) {
    console.error(target + ' is stale. Run npm run build.');
    process.exitCode = 1;
  } else {
    fs.mkdirSync(path.dirname(target), { recursive:true });
    fs.writeFileSync(target, js, {mode: offset ? 0o755 : 0o644});
  }
}

for (const dir of ['.', 'public', 'bin', 'hooks', 'deploy/computer', 'test', 'test/fixtures']) {
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir)) {
    const target = path.posix.join(dir, name);
    if (/\.m?js$/.test(name) && !outputs.has(target)) {
      console.error(target + ' has no TypeScript source. Move it to src/ or remove the obsolete output.');
      process.exitCode = 1;
    }
  }
}
