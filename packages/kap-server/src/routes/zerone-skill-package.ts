import { cp, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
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

const catalogRevision = 'e1c3745c8c869b8c97450c8275ba0eae8c8fd256';
const egoRevision = 'aa6659cf86bb3e0e16625baa1d5785bbad0e38f5';
const weeklyReportInstructions = 'Use the bundled scripts from the skill directory. For Word export, run `uv run --no-project --with python-docx --with markdown --with beautifulsoup4 python <absolute path to scripts/md_to_docx.py> <input.md> <output.docx>` with each path quoted as needed. uv prepares the documented Python dependencies in an isolated environment. If uv is unavailable, report that Word export requires uv or the Python dependencies and provide the Markdown report.';

export async function installZeroneSkillPackage(plugins: IPluginService, name: string): Promise<PluginSummary> {
  const origin = name === 'ego-browser'
    ? { repo: 'CitroLabs/ego-lite', root: `ego-lite-${egoRevision}`, revision: egoRevision, directory: 'skills' }
    : { repo: 'Zerone-Agent/agent-use-skills', root: `agent-use-skills-${catalogRevision}`, revision: catalogRevision, directory: 'awesome-skills/skills' };
  const temp = await mkdtemp(path.join(tmpdir(), 'kimi-zerone-skill-'));
  try {
    const archive = await downloadZip(`https://codeload.github.com/${origin.repo}/zip/${origin.revision}`, AbortSignal.timeout(30_000));
    const extracted = path.join(temp, 'archive');
    await extractZip(archive, extracted);
    const repository = path.join(extracted, origin.root);
    const skillDirectory = path.join(repository, origin.directory, name);
    const file = await stat(path.join(skillDirectory, 'SKILL.md')).catch(() => undefined);
    if (!file?.isFile()) {
      throw new Error2(ErrorCodes.VALIDATION_FAILED, '这个条目的来源目前没有可自动安装的技能包，请在 Zerone 查看原始安装说明。');
    }
    const pluginRoot = path.join(temp, 'plugin');
    const skillsDir = path.join(pluginRoot, 'skills');
    await mkdir(skillsDir, { recursive: true });
    await Promise.all([
      cp(skillDirectory, path.join(skillsDir, name), { recursive: true }),
      cp(path.join(repository, 'LICENSE'), path.join(pluginRoot, 'LICENSE')),
      writeFile(path.join(pluginRoot, 'kimi.plugin.json'), JSON.stringify({
        name: `zerone-${name}`,
        homepage: `https://skills.zerone.run/zh/skill/${name}`,
        description: `Zerone · ${name}`,
        interface: { displayName: name },
        skills: './skills',
        ...(name === 'weekly-report' ? { skillInstructions: weeklyReportInstructions } : {}),
      }), { mode: 0o600 }),
    ]);
    return await plugins.installPlugin({ source: pluginRoot });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
