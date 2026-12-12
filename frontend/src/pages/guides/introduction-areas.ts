import { BookOpen, FlaskConical, Settings, Signpost, Wallet } from 'lucide-react'

export const INTRODUCTION_AREAS = [
  {
    title: 'Guides',
    description: 'Practical step by step information on how to do stuff',
    learnMoreLabel: 'Learn more about Guides',
    icon: Signpost,
    to: '/guides/introduction/guides',
  },
  {
    title: 'Library',
    description: 'Articles that let you dive deeper into the theoretical parts of Bitcoin',
    learnMoreLabel: 'Learn more about the Library',
    icon: BookOpen,
    to: '/guides/introduction/library',
  },
  {
    title: 'Lab',
    description:
      'An offline Bitcoin simulator that lets you explore concepts like transactions and mining.',
    learnMoreLabel: 'Learn more about the Lab',
    icon: FlaskConical,
    to: '/guides/introduction/lab',
  },
  {
    title: 'Wallet',
    description:
      'Create one or more feature-rich wallets that can operate on different Bitcoin networks.',
    learnMoreLabel: 'Learn more about the Wallet',
    icon: Wallet,
    to: '/guides/introduction/wallet',
  },
  {
    title: 'Settings',
    description:
      'Bitcoin Codex starts with a minimal set of features enabling a streamlined exploration of Bitcoin. Here, you can unlock additional features and customize your experience',
    learnMoreLabel: 'Learn more about Settings',
    icon: Settings,
    to: '/guides/introduction/settings',
  },
] as const
