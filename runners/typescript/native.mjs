import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname,join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function rustTools(source, output) {
  const git = (...args) => execFileSync('git',args,{cwd:source,encoding:'utf8'}).trim();
  const revision = git('rev-parse','HEAD');
  assert.equal(git('status','--porcelain','--untracked-files=normal'),'','use clean Rust sources');
  const raw = execFileSync('cargo',['build','--locked','--example','chart','--example','scenario',
    '--message-format=json'],{cwd:source,encoding:'utf8'});
  const artifacts = raw.trim().split('\n').map(line => JSON.parse(line)).filter(m => m.target);
  const library = name => artifacts.find(m => m.target.name === name &&
    m.filenames?.some(p => p.endsWith('.rlib'))).filenames.find(p => p.endsWith('.rlib'));
  const exe = name => artifacts.find(m => m.target.name === name && m.executable).executable;
  const bridge = join(output,process.platform === 'win32' ? 'probe.exe' : 'probe');
  execFileSync('rustc', ['--edition=2024',fileURLToPath(new URL('../rust/probe.rs',import.meta.url)),
    '-L','dependency='+dirname(library('footprint_rs')),
    '--extern','footprint_rs='+library('footprint_rs'),'--extern','serde_json='+library('serde_json'),
    '-o',bridge],{stdio:'inherit'});
  return {chart:exe('chart'),scenario:exe('scenario'),bridge,revision};
}
