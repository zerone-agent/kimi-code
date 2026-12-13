export function methodContent(skill: { name: string; prompt: string }): string {
  return '技能 · ' + skill.name + '\n' + skill.prompt;
}
