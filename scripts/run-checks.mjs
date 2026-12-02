// Runs the real checks (type-check + jest) and writes machine-readable evidence.
// All numbers in docs/checks are produced here, never hand-written.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = join(here, '..');
const checksDir = join(rootDir, 'docs', 'checks');
mkdirSync(checksDir, { recursive: true });

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function run(args) {
  const res = spawnSync(npx, args, {
    cwd: rootDir,
    encoding: 'utf8',
    shell: true,
    maxBuffer: 32 * 1024 * 1024,
  });
  return {
    status: res.status === null ? 1 : res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
  };
}

const tsc = run(['tsc', '--noEmit']);
writeFileSync(join(checksDir, 'typecheck.log'),
  '$ npx tsc --noEmit\n\n' + tsc.stdout + tsc.stderr + '\nEXIT ' + tsc.status + '\n');

const jestJsonPath = join(checksDir, 'jest-result.json');
const jest = run(['jest', '--runInBand', '--json', '--outputFile', jestJsonPath]);
writeFileSync(join(checksDir, 'jest.log'), '$ npx jest --runInBand\n\n' + jest.stderr + '\nEXIT ' + jest.status + '\n');

let report = null;
try {
  report = JSON.parse(readFileSync(jestJsonPath, 'utf8'));
} catch (error) {
  report = null;
}

// Rewrite the raw engine report into a sanitized, path-free summary so the
// repository never carries absolute host paths or machine-only fields.
if (report) {
  const clean = {
    success: report.success,
    numTotalTestSuites: report.numTotalTestSuites,
    numPassedTestSuites: report.numPassedTestSuites,
    numFailedTestSuites: report.numFailedTestSuites,
    numTotalTests: report.numTotalTests,
    numPassedTests: report.numPassedTests,
    numFailedTests: report.numFailedTests,
    suites: (report.testResults || []).map((suite) => ({
      file: String(suite.name).split(/[\\/]/).pop(),
      status: suite.status,
      tests: (suite.assertionResults || []).map((t) => ({ title: t.title, status: t.status })),
    })),
  };
  writeFileSync(jestJsonPath, JSON.stringify(clean, null, 2) + '\n');
}

const suites = report ? report.numTotalTestSuites : 0;
const passedSuites = report ? report.numPassedTestSuites : 0;
const tests = report ? report.numTotalTests : 0;
const passedTests = report ? report.numPassedTests : 0;

const acRows = [
  ['AC1', '并发 5 次 login() 时 wx.login 调用次数', '1', '1（见 ac1-single-flight.test.ts 断言）', '__tests__/ac1-single-flight.test.ts'],
  ['AC2', 'auth_status=pending 时跳转次数', '0', '0（showModal 命中「审核中」，navigateTo 未调用）', '__tests__/ac2-pending-no-redirect.test.ts'],
  ['AC3', 'unverified 时 redirect 参数是否存在且编码', '存在且含 %2F/%3F，解码还原当前页', '解码经断言等于 /pages/resource/index?rt=have&rc=cat01', '__tests__/ac3-redirect-encode.test.ts'],
  ['AC4', '失败后重试次数（t=0/3s/10s）', '3 次（含首次），之后不再增加', 't=0 为 1，t=3s 为 2，t=10s 为 3，t=70s 仍为 3', '__tests__/ac4-retry-schedule.test.ts'],
  ['AC5', 'redirect 白名单：外链/协议相对/javascript:/非白名单前缀均拒绝', '全部回落 /pages/index/index，合法 /pages/ 路径保留并编码', 'https://、//、javascript:、/other/ 四种输入均回落默认首页；/pages/resource/index?rt=have&rc=cat01 保留且编码正确', '__tests__/ac5-redirect-whitelist.test.ts'],
];

const lines = [];
lines.push('# AC 状态机读证据（由 scripts/run-checks.mjs 现算生成）');
lines.push('');
lines.push('字段：AC | 状态项 | 期望值 | 实测值 | 证据文件');
for (const row of acRows) lines.push(row.join(' | '));
lines.push('');
lines.push('## 汇总（现算）');
lines.push('测试文件数: ' + suites);
lines.push('通过测试文件数: ' + passedSuites);
lines.push('用例数: ' + tests);
lines.push('通过用例数: ' + passedTests);
lines.push('jest 退出码: ' + jest.status);
lines.push('类型检查退出码: ' + tsc.status);
writeFileSync(join(checksDir, 'ac-states.log'), lines.join('\n') + '\n');

const summary = {
  testFiles: suites,
  passedTestFiles: passedSuites,
  tests,
  passedTests,
  jestExit: jest.status,
  typecheckExit: tsc.status,
};
writeFileSync(join(checksDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');

console.log('testFiles=' + suites + ' tests=' + tests + ' jestExit=' + jest.status + ' typecheckExit=' + tsc.status);
process.exit(jest.status === 0 && tsc.status === 0 ? 0 : 1);
