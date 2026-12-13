import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  downloadZip,
  Error2,
  ErrorCodes,
  extractZip,
  type IPluginService,
  type PluginSummary,
} from '@moonshot-ai/agent-core-v2';

const catalogRevision = '9b1f5d6e5bbc92c11ed3f23d38cb3fac5f8ad537';
interface SkillSource {
  repo: string;
  revision: string;
  directory: string;
  bundle?: boolean;
}

const externalSources = new Map<string, SkillSource>([
  ['baoyu-skills', { repo: 'JimLiu/baoyu-skills', revision: 'bf1ff076e25f8da4a339eb1c8cf03361fea5ea4c', directory: 'skills', bundle: true }],
  ['ego-browser', { repo: 'CitroLabs/ego-lite', revision: 'aa6659cf86bb3e0e16625baa1d5785bbad0e38f5', directory: 'skills/ego-browser' }],
  ['academic-research-skills', { repo: 'Imbad0202/academic-research-skills', revision: '8eb86695f62632743b369bca8857c5b69bf86ace', directory: '.', bundle: true }],
  ['agent-browser', { repo: 'vercel-labs/agent-browser', revision: '8e9f220d597179f9176e1b0c99f569fd2ef40f8e', directory: 'skills/agent-browser' }],
  ['anti-distill', { repo: 'leilei926524-tech/anti-distill', revision: '21e6aa9c72a03a5456eeb4cd63234a2fa2935387', directory: '.' }],
  ['colleague-skill', { repo: 'titanwings/colleague-skill', revision: '0afc45c29c360ba7bc8260f1bb0bf34e9155f4fa', directory: '.' }],
  ['feishu-cli', { repo: 'larksuite/cli', revision: 'ed1250820a5838b150a94488a8ecde50a0bdf009', directory: 'skills', bundle: true }],
  ['guizang-ppt-skill', { repo: 'op7418/guizang-ppt-skill', revision: '93d21bf4a73a851907a6eb00acbf30618236667a', directory: '.' }],
  ['huashu-design', { repo: 'alchaincyf/huashu-design', revision: '43dc901889c24750a5661fd8defdd98695c57155', directory: '.' }],
  ['ian-xiaohei-illustrations', { repo: 'helloianneo/ian-xiaohei-illustrations', revision: '8961915fcdbca57f288ec52b173056501d8a87f2', directory: 'ian-xiaohei-illustrations' }],
  ['impeccable', { repo: 'pbakaus/impeccable', revision: '576d05a77ec2ef4751301f5d1d557880b3234391', directory: '.agents/skills/impeccable' }],
  ['jev-router', { repo: 'zerone-agents/jev-model-router', revision: '0b08d00add016fa40c0fd82cab6345d1b022bf16', directory: 'skills/jev-router' }],
  ['ljg-skills', { repo: 'lijigang/ljg-skills', revision: '76b5fb9b657f420287a421737a3a9778c9e53379', directory: 'skills', bundle: true }],
  ['maoxuan-product-agent', { repo: 'atdy/maoxuan-product-agent', revision: '4e73dff057ef24a1acc185b03e384769e3961e65', directory: 'product-decision-agent' }],
  ['mattpocock-skills', { repo: 'mattpocock/skills', revision: '26fa27ad68141638ee4bc87a99b37dbca79a13da', directory: 'skills', bundle: true }],
  ['minimax-skills', { repo: 'MiniMax-AI/skills', revision: '02853d885acb1abc157477ce00c4d98a8ed14a71', directory: 'skills', bundle: true }],
  ['officecli', { repo: 'iOfficeAI/OfficeCLI', revision: '95b66e3392a33ec6150cbb2a18b2efaa99cabf76', directory: 'skills/officecli' }],
  ['oil-visual', { repo: 'oil-oil/oil-visual', revision: '2ddf6aa5b902b65a46ae9f9c5173c23b7a6461b6', directory: '.' }],
  ['opencli', { repo: 'jackwener/OpenCLI', revision: '249b403e4ba5f3fd899fa94f8571237e4b9afcbf', directory: 'skills', bundle: true }],
  ['ppt-master', { repo: 'hugohe3/ppt-master', revision: 'f266a32917550b9adbeff692883c3068f8732c4a', directory: 'skills/ppt-master' }],
  ['pua', { repo: 'tanweai/pua', revision: 'e6e6cd237ad17750d179674bff52f8184abea8fd', directory: 'skills/pua' }],
  ['qiushi-skill', { repo: 'HughYau/qiushi-skill', revision: 'd25b9a46a226bedc659561e72c487ab33d9a074a', directory: 'skills', bundle: true }],
  ['renwei-writing', { repo: 'orange2ai/renwei-writing', revision: 'c6566884997f3688478f43ecdac29423757548a0', directory: '.' }],
  ['slidev', { repo: 'slidevjs/slidev', revision: 'dd05e1d93e4fd1aa23ff68714f25886abac92be2', directory: 'skills/slidev' }],
  ['superpowers', { repo: 'obra/superpowers', revision: '522986dabe61efd8bee711a6ffe30df679cf6195', directory: 'skills', bundle: true }],
  ['taste-skill', { repo: 'Leonxlnx/taste-skill', revision: '952435f63acece7d2fcb4b4d3c1786c1c43603e0', directory: 'skills/taste-skill' }],
  ['ui-ux-pro-max-skill', { repo: 'nextlevelbuilder/ui-ux-pro-max-skill', revision: '24355cfcc5296872bd9ebda9fe523f8b92230075', directory: '.claude/skills/ui-ux-pro-max' }],
  ['webapp-testing', { repo: 'anthropics/skills', revision: 'c82f95bc9d46711013adb11f692bcd915f559ce0', directory: 'skills/webapp-testing' }],
  ['wewrite', { repo: 'oaker-io/wewrite', revision: 'e148c1f4763119505c2e0e6d73a408e31939253d', directory: 'skills/wewrite' }],
  ['xenho-cover', { repo: 'PPory/xenho-cover', revision: '153f1a19bc2aec7f279070980d0508f3cee838a5', directory: '.' }],
  ['zhub-management', { repo: 'zerone-agents/agent-hub', revision: 'e0da8dd163c2f8bc6020179b30ce07326c3c9a12', directory: 'skills/zhub-management' }],
]);

const weeklyReportInstructions = 'Use the bundled scripts from the skill directory. For Word export, run `uv run --no-project --with python-docx --with markdown --with beautifulsoup4 python <absolute path to scripts/md_to_docx.py> <input.md> <output.docx>` with each path quoted as needed. uv prepares the documented Python dependencies in an isolated environment. If uv is unavailable, report that Word export requires uv or the Python dependencies and provide the Markdown report.';

export async function installZeroneSkillPackage(plugins: IPluginService, name: string): Promise<PluginSummary> {
  if (name === 'gstack' || name === 'fuck-u-code-analysis') {
    throw new Error2(ErrorCodes.VALIDATION_FAILED, '此技能需要单独配置外部工具，请查看 Zerone 安装指南。');
  }
  const origin: SkillSource = externalSources.get(name) ?? {
    repo: 'Zerone-Agent/agent-use-skills',
    revision: catalogRevision,
    directory: `awesome-skills/skills/${name}`,
  };
  const temp = await mkdtemp(path.join(tmpdir(), 'kimi-zerone-skill-'));
  try {
    const archive = await downloadZip(`https://codeload.github.com/${origin.repo}/zip/${origin.revision}`, AbortSignal.timeout(120_000));
    const extracted = path.join(temp, 'archive');
    await extractZip(archive, extracted);
    const roots = await readdir(extracted);
    const root = roots.find(item => item.endsWith(`-${origin.revision}`));
    if (!root) throw new Error2(ErrorCodes.VALIDATION_FAILED, '技能包与指定的源码版本不一致。');
    const repository = path.join(extracted, root);
    const source = path.join(repository, origin.directory);
    const directories = origin.bundle
      ? (await readdir(source, { recursive: name === 'mattpocock-skills', withFileTypes: true }))
          .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
          .map(entry => path.join(entry.parentPath, entry.name))
      : [source];
    const pluginRoot = path.join(temp, 'plugin');
    const skillsDir = path.join(pluginRoot, 'skills');
    await mkdir(skillsDir, { recursive: true });
    const installed = new Set<string>();
    for (const directory of directories) {
      const file = await stat(path.join(directory, 'SKILL.md')).catch(() => undefined);
      if (!file?.isFile()) continue;
      const child = origin.bundle ? path.basename(directory) : name;
      if (installed.has(child)) throw new Error2(ErrorCodes.VALIDATION_FAILED, `技能合集存在重名技能：${child}`);
      await cp(directory, path.join(skillsDir, child), { recursive: true });
      installed.add(child);
    }
    if (!installed.size) {
      throw new Error2(ErrorCodes.VALIDATION_FAILED, `没有找到 ${name} 的 SKILL.md，请查看 Zerone 安装指南。`);
    }
    if (name === 'ibkr-cli') {
      const skillMd = path.join(skillsDir, name, 'SKILL.md');
      const markdown = await readFile(skillMd, 'utf8');
      const quotedDescription = markdown.replace(
        /^(---\r?\nname: ibkr-cli\r?\ndescription: )(Guide Interactive Brokers CLI operations: [^\r\n]+)(?=\r?\n---\r?\n)/u,
        (_match, header: string, description: string) => header + JSON.stringify(description),
      );
      await writeFile(skillMd, quotedDescription);
    }
    if (name === 'baoyu-skills') {
      for (const item of ['packages', 'scripts', 'package.json', 'package-lock.json']) {
        await cp(path.join(repository, item), path.join(pluginRoot, item), { recursive: true });
      }
    }
    const license = (await readdir(repository)).find(item => /^licen[sc]e(?:\.md|\.txt)?$/i.test(item));
    if (license) await cp(path.join(repository, license), path.join(pluginRoot, license));
    await writeFile(path.join(pluginRoot, 'kimi.plugin.json'), JSON.stringify({
        name: `zerone-${name}`,
        homepage: `https://skills.zerone.run/zh/skill/${name}`,
        description: `Zerone · ${name}`,
        interface: { displayName: name },
        skills: './skills',
        ...(name === 'weekly-report' ? { skillInstructions: weeklyReportInstructions } : {}),
      }), { mode: 0o600 });
    return await plugins.installPlugin({ source: pluginRoot });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
