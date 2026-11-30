import React from 'react';
import { Compass, GraduationCap, ListChecks, ShieldCheck } from 'lucide-react';
import { buildQuickPrompts } from '../quickPrompts';
import './QuickPromptChips.css';

const ICONS = {
  'list-checks': ListChecks,
  'shield-check': ShieldCheck,
  'graduation-cap': GraduationCap,
  compass: Compass,
};

/**
 * Starter questions listed quietly under the chat input. Clicking one sends it
 * at once through the parent's existing send handler.
 */
export default function QuickPromptChips({ language = 'vi', disabled = false, onSelect }) {
  const prompts = buildQuickPrompts(language);
  return (
    <ul className="quick-prompts" aria-label={language === 'vi' ? 'Câu hỏi gợi ý' : 'Suggested questions'}>
      {prompts.map((prompt) => {
        const Icon = ICONS[prompt.icon] || ListChecks;
        return (
          <li key={prompt.id}>
            <button
              type="button"
              className="quick-prompts__item"
              disabled={disabled}
              onClick={() => onSelect(prompt.text)}
            >
              <Icon size={18} aria-hidden="true" className="quick-prompts__icon" />
              <span className="quick-prompts__text">{prompt.text}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
