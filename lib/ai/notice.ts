// AI transparency notice text (governance document 03). Shown at /ai-notice to every role.
// Keep in step with documents/03_AI_Transparency_Notice — bump the version when the text changes.
import { tx } from "@/lib/i18n/config";

export const AI_NOTICE_VERSION = "1.0 (16 Nov 2026)";

export interface NoticeSection { title: string; body: string[]; list?: string[] }

export const AI_NOTICE_SECTIONS: NoticeSection[] = [
  {
    title: tx("What this tool does"),
    body: [
      tx("The Edstellar TNA / TNI Engine helps your organisation work out which skills people need to develop and plan training for them. It uses your self-assessment, your manager's rating, your role's required skill levels and focus-group discussions."),
    ],
  },
  {
    title: tx("What AI does — and does not do"),
    body: [tx("AI (Anthropic's Claude model) is used only to draft text and suggestions that a person then reviews. It is used for:")],
    list: [
      tx("Reading job descriptions to propose the skills and levels each role needs (reviewed by the framework owner before it is locked)."),
      tx("Turning focus-group notes into structured observations and themes (confirmed by the facilitator; no names are kept)."),
      tx("Proposing the order of steps in a learning path (reviewed by HR or your manager; the rules for prerequisites and timing are applied by the system, not the AI)."),
      tx("Drafting the narrative of the organisation's TNA report (edited and approved by HR before it is locked)."),
    ],
  },
  {
    title: tx("Decisions AI does not make"),
    body: [
      tx("AI does not rate you, calculate your skill gaps, rank priorities, decide who gets training, or make any employment decision. Your skill gaps are calculated by fixed rules from the ratings (required level minus current level). Ratings come from you, your manager and, where used, department-head calibration."),
    ],
  },
  {
    title: tx("What information is shared with the AI provider"),
    body: [
      tx("Only the text needed for the task is sent — for example job-description text, anonymised focus-group notes, or a list of skill gaps. In the standard setting, names, email addresses, phone numbers and employee IDs are replaced with placeholders before anything leaves the system and are put back only in the reply. Your individual survey answers are not sent to the AI. The one exception is learning-path drafting: the current and required levels for your top skill gaps are sent so the AI can propose an order, with your name replaced by a placeholder."),
      tx("Your organisation can choose to run the AI inside its own cloud, on its own servers, or switch AI off completely; the current setting is shown above."),
    ],
  },
  {
    title: tx("Human review and your rights"),
    body: [
      tx("Every AI output is a draft. It is reviewed, edited or rejected by a named role before it is used, and each action is recorded in the audit log."),
      tx("If you think something about you is wrong — a rating, a gap, a development plan or a learning path — raise it with your manager or HR. They can correct it, and the change is recorded. You can also ask HR which parts of your plan were drafted with AI help."),
    ],
  },
  {
    title: tx("Questions or concerns"),
    body: [
      tx("Contact your HR team, or report a concern about AI output to your programme administrator, who logs it as an AI incident on the AI & Deployment page."),
    ],
  },
];
