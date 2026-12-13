import * as fs from 'fs';
import * as path from 'path';
import { Logger } from './Logger';

interface Guide {
  tags?: string[];
  keywords?: string[];
  file: string;
}

// Operator-only configuration. Never resolve a filename from a tag, task or project.
export class PromptGuides {
  static append(prompt: string, directory: string): string {
    const config = path.join(directory, 'prompt-guides.json');
    if (!fs.existsSync(config)) return prompt;
    try {
      const rules: Guide[] = JSON.parse(fs.readFileSync(config, 'utf8'));
      const prefix = prompt.match(/^\s*(?:\[[^\]\r\n]{1,64}\]\s*)+/)?.[0] || '';
      const tags = new Set(Array.from(prefix.matchAll(/\[([^\]]+)\]/g), m => m[1]));
      const seen = new Set<string>();
      const context: string[] = [];
      for (const rule of rules) {
        if (!rule.tags?.some(t => tags.has(t)) && !rule.keywords?.some(k => k && prompt.includes(k))) continue;
        if (!path.isAbsolute(rule.file) || !rule.file.endsWith('.md') || seen.has(rule.file)) continue;
        seen.add(rule.file);
        let summary = '';
        try {
          const info = fs.lstatSync(rule.file);
          if (info.isFile() && info.size <= 256 * 1024) {
            const doc = fs.readFileSync(rule.file, 'utf8');
            summary = /<!-- auto -->([\s\S]*?)<!-- \/auto -->/.exec(doc)?.[1].trim().slice(0, 600) || '';
          }
        } catch {
          Logger.warn('PromptGuides', 'Guide unavailable');
        }
        context.push([rule.file, summary].filter(Boolean).join('\n'));
        if (context.length >= 8) break;
      }
      if (!context.length) return prompt;
      return prompt + '\n\n<workspace-guides>\n' + context.join('\n\n') + '\n</workspace-guides>';
    } catch {
      Logger.warn('PromptGuides', 'Invalid guide configuration');
      return prompt;
    }
  }
}
