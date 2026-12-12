import type { SyllabusPlan, SyllabusSubject, SyllabusChapter, SyllabusTopic } from '../src/types.ts';
import { generateSyllabusId } from './syllabusUtils.ts';

export interface SyllabusTemplate {
  id: string;
  title: string;
  targetExam: string;
  description: string;
  category: 'competitive' | 'university' | 'technical';
  subjectsCount: number;
  topicsCount: number;
  icon: string;
  subjects: Array<{
    name: string;
    description: string;
    icon: string;
    color: string;
    chapters: Array<{
      name: string;
      description?: string;
      topics: Array<{
        name: string;
        difficulty?: 'easy' | 'medium' | 'hard';
        subtopics?: string[];
      }>;
    }>;
  }>;
}

export const SYLLABUS_TEMPLATES: SyllabusTemplate[] = [
  {
    id: 'tpl_ssc_cgl',
    title: 'SSC CGL 2026 Comprehensive Curriculum',
    targetExam: 'SSC CGL',
    description: 'Complete Tier 1 & Tier 2 master syllabus covering Quantitative Aptitude, Reasoning, English Comprehension, and General Awareness.',
    category: 'competitive',
    subjectsCount: 4,
    topicsCount: 20,
    icon: '🏛️',
    subjects: [
      {
        name: 'Quantitative Aptitude',
        description: 'Arithmetic, Advanced Math, Algebra & Geometry',
        icon: '📐',
        color: '#10b981',
        chapters: [
          {
            name: 'Percentage & Calculations',
            description: 'Fraction to percentage conversions, successive percent, base shifts',
            topics: [
              { name: 'Basic Concepts & Fraction to Percentage Table', difficulty: 'easy', subtopics: ['Fraction conversion', 'Base comparison'] },
              { name: 'Percentage Increase and Decrease', difficulty: 'medium', subtopics: ['Net change', 'Price-Consumption-Expenditure'] },
              { name: 'Successive Percentage Changes', difficulty: 'medium', subtopics: ['Successive discount', 'Area impact'] },
              { name: 'Past Years Exam Questions & Shortcuts', difficulty: 'hard', subtopics: ['PYQs 2021-2024'] },
            ],
          },
          {
            name: 'Profit, Loss & Discount',
            description: 'Cost Price, Selling Price, Marked Price and Discount models',
            topics: [
              { name: 'Cost Price, Selling Price & Markup', difficulty: 'easy', subtopics: ['CP/SP formulas'] },
              { name: 'Dishonest Dealer & Faulty Weights', difficulty: 'hard', subtopics: ['Weight fraud', 'True profit %'] },
              { name: 'Equivalent Single Discounts', difficulty: 'medium', subtopics: ['Chain discounts'] },
            ],
          },
          {
            name: 'Ratio, Proportion & Mixture',
            description: 'Ratio operations, partnerships and allegation rules',
            topics: [
              { name: 'Compound Ratio & Proportions', difficulty: 'easy', subtopics: ['Mean and third proportion'] },
              { name: 'Rule of Alligation & Replacement', difficulty: 'hard', subtopics: ['Repeated replacement formula'] },
            ],
          },
        ],
      },
      {
        name: 'General Intelligence & Reasoning',
        description: 'Verbal & Non-Verbal logical problem solving',
        icon: '🧩',
        color: '#3b82f6',
        chapters: [
          {
            name: 'Analogy & Classification',
            description: 'Semantic, symbolic, and numerical relations',
            topics: [
              { name: 'Number & Letter Analogies', difficulty: 'easy', subtopics: ['Pattern detection'] },
              { name: 'Odd One Out Classification', difficulty: 'medium', subtopics: ['Group oddity'] },
            ],
          },
          {
            name: 'Syllogism & Logical Deduction',
            description: 'Venn diagrams, statement-conclusion rules',
            topics: [
              { name: 'Two-Statement Syllogisms', difficulty: 'medium', subtopics: ['Venn diagram method'] },
              { name: 'Possibility Cases & Either-Or Rules', difficulty: 'hard', subtopics: ['Complementary pairs'] },
            ],
          },
        ],
      },
      {
        name: 'English Comprehension',
        description: 'Grammar, vocabulary, sentence correction, and reading comprehension',
        icon: '📖',
        color: '#8b5cf6',
        chapters: [
          {
            name: 'English Grammar & Usage',
            description: 'Subject-verb agreement, tenses, prepositions, and active/passive voice',
            topics: [
              { name: 'Subject-Verb Agreement Master Rules', difficulty: 'medium', subtopics: ['Singular vs plural verbs'] },
              { name: 'Direct & Indirect Speech Conversion', difficulty: 'medium', subtopics: ['Reporting verbs', 'Tense shifts'] },
              { name: 'Common Error Spotting in Sentences', difficulty: 'hard', subtopics: ['Parallelism', 'Modifiers'] },
            ],
          },
          {
            name: 'Vocabulary & Idioms',
            description: 'Synonyms, antonyms, idioms, phrases, and one-word substitutions',
            topics: [
              { name: 'High-Frequency Exam Vocabulary (500 words)', difficulty: 'medium', subtopics: ['Root words'] },
              { name: 'Important Idioms & Phrases', difficulty: 'easy', subtopics: ['Historical idioms'] },
            ],
          },
        ],
      },
      {
        name: 'General Awareness / GS',
        description: 'History, Polity, Geography, Economy, Science, and Current Affairs',
        icon: '🌍',
        color: '#f59e0b',
        chapters: [
          {
            name: 'Indian Polity & Constitution',
            description: 'Preamble, Fundamental Rights, Directive Principles, and Judiciary',
            topics: [
              { name: 'Preamble & Constitutional Borrowings', difficulty: 'easy', subtopics: ['Key amendments'] },
              { name: 'Fundamental Rights (Articles 12-35)', difficulty: 'medium', subtopics: ['Writs', 'Article 21 & 32'] },
              { name: 'Union Executive: President & Prime Minister', difficulty: 'medium', subtopics: ['Emergency provisions'] },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'tpl_upsc_cse',
    title: 'UPSC Civil Services (CSE) Foundation',
    targetExam: 'UPSC CSE',
    description: 'Foundation curriculum for General Studies Paper I to IV and CSAT with structured analytical subjects.',
    category: 'competitive',
    subjectsCount: 4,
    topicsCount: 16,
    icon: '⚖️',
    subjects: [
      {
        name: 'GS 1: History, Heritage & Geography',
        description: 'Ancient, Medieval, Modern History, World History, and Physical Geography',
        icon: '🏛️',
        color: '#8b5cf6',
        chapters: [
          {
            name: 'Modern Indian History',
            description: 'Mid-18th century to present, Freedom Struggle',
            topics: [
              { name: '1857 Revolt & Impact on British Crown Rule', difficulty: 'medium', subtopics: ['Causes', 'Administrative reforms'] },
              { name: 'Socio-Religious Reform Movements', difficulty: 'medium', subtopics: ['Brahmo Samaj', 'Arya Samaj'] },
              { name: 'Gandhian Era & Mass National Movements', difficulty: 'hard', subtopics: ['Non-Cooperation', 'Civil Disobedience', 'Quit India'] },
            ],
          },
          {
            name: 'Physical & Human Geography',
            description: 'Geomorphology, Climatology, Oceanography, and Resources',
            topics: [
              { name: 'Plate Tectonics & Volcanism', difficulty: 'medium', subtopics: ['Boundary types', 'Continental drift'] },
              { name: 'Atmospheric Circulation & Monsoons', difficulty: 'hard', subtopics: ['Jet streams', 'El Niño & La Niña'] },
            ],
          },
        ],
      },
      {
        name: 'GS 2: Governance, Constitution & Polity',
        description: 'Indian Constitution, Governance, Social Justice, and International Relations',
        icon: '📜',
        color: '#3b82f6',
        chapters: [
          {
            name: 'Constitutional Framework',
            description: 'Federalism, Separation of powers, Constitutional bodies',
            topics: [
              { name: 'Federal Structure & Centre-State Relations', difficulty: 'hard', subtopics: ['Article 256-263', 'Finance Commission'] },
              { name: 'Judicial Review & Basic Structure Doctrine', difficulty: 'hard', subtopics: ['Kesavananda Bharati case'] },
            ],
          },
        ],
      },
      {
        name: 'GS 3: Economy, Environment & Security',
        description: 'Economic Development, Bio-diversity, Security, and Disaster Management',
        icon: '📊',
        color: '#10b981',
        chapters: [
          {
            name: 'Indian Economy & Macro Trends',
            description: 'Planning, Growth, Employment, Fiscal & Monetary policy',
            topics: [
              { name: 'Monetary Policy Committee & Inflation Targeting', difficulty: 'medium', subtopics: ['Repo rates', 'CPI vs WPI'] },
              { name: 'Fiscal Deficit & FRBM Framework', difficulty: 'medium', subtopics: ['Revenue vs Capital expenditure'] },
            ],
          },
          {
            name: 'Environment & Climate Change',
            description: 'Conventions, Protected areas, and Renewable energy',
            topics: [
              { name: 'UNFCCC COP Summits & Paris Agreement Goals', difficulty: 'medium', subtopics: ['NDCs', 'Net-zero commitments'] },
            ],
          },
        ],
      },
      {
        name: 'GS 4: Ethics, Integrity & Aptitude',
        description: 'Ethics in human actions, Attitude, Foundational values, Case studies',
        icon: '🧠',
        color: '#ec4899',
        chapters: [
          {
            name: 'Moral Philosophers & Thinkers',
            description: 'Western and Indian ethical traditions',
            topics: [
              { name: 'Deontology vs Utilitarianism in Governance', difficulty: 'medium', subtopics: ['Kant vs Bentham'] },
              { name: 'Administrative Case Study Analysis Framework', difficulty: 'hard', subtopics: ['Stakeholder matrix'] },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'tpl_university_semester',
    title: 'University Degree / Semester Coursework',
    targetExam: 'University Semester',
    description: 'Structured framework for university semester exams, core majors, electives, and term projects.',
    category: 'university',
    subjectsCount: 4,
    topicsCount: 14,
    icon: '🎓',
    subjects: [
      {
        name: 'Core Theory Major I',
        description: 'Primary core course discipline and theoretical foundations',
        icon: '📚',
        color: '#3b82f6',
        chapters: [
          {
            name: 'Unit 1: Fundamentals & Conceptual Models',
            description: 'Theoretical foundations and core theorems',
            topics: [
              { name: 'Foundational Principles & Classical Theories', difficulty: 'easy', subtopics: ['Definitions', 'Core axioms'] },
              { name: 'Mathematical Formulations & Derivations', difficulty: 'medium', subtopics: ['Proof techniques'] },
            ],
          },
          {
            name: 'Unit 2: Applied Methodologies',
            description: 'Practical analysis and domain problem solving',
            topics: [
              { name: 'System Modeling & Analytical Case Studies', difficulty: 'hard', subtopics: ['Numerical problems'] },
            ],
          },
        ],
      },
      {
        name: 'Core Theory Major II',
        description: 'Secondary mandatory departmental subject',
        icon: '🔬',
        color: '#10b981',
        chapters: [
          {
            name: 'Unit 1: Architecture & Structural Mechanisms',
            description: 'Structural breakdown and system interfaces',
            topics: [
              { name: 'Structural Architecture Overview', difficulty: 'easy', subtopics: ['Component hierarchy'] },
              { name: 'Protocol Standards & Implementation Guidelines', difficulty: 'medium', subtopics: ['Standards compliance'] },
            ],
          },
        ],
      },
      {
        name: 'Departmental Elective Course',
        description: 'Specialization elective or interdisciplinary seminar',
        icon: '⚡',
        color: '#f59e0b',
        chapters: [
          {
            name: 'Contemporary Research & Innovations',
            description: 'Emerging literature, papers, and future trends',
            topics: [
              { name: 'Literature Review of Landmark Research Papers', difficulty: 'medium', subtopics: ['Critical evaluation'] },
              { name: 'Future Applications & Industry Best Practices', difficulty: 'easy', subtopics: ['Industry trends'] },
            ],
          },
        ],
      },
      {
        name: 'Laboratory Practicals & Term Project',
        description: 'Hands-on practical experiments, reports, and viva preparation',
        icon: '💻',
        color: '#8b5cf6',
        chapters: [
          {
            name: 'Experiments & Technical Viva',
            description: 'Lab setups, code repositories, and defense questions',
            topics: [
              { name: 'Lab Experiment Worksheets & Code Review', difficulty: 'medium', subtopics: ['Code execution', 'Result plots'] },
              { name: 'Project Presentation & Viva Prep Questions', difficulty: 'medium', subtopics: ['Defense slides', 'FAQ list'] },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'tpl_tech_coding',
    title: 'Software Engineering & Coding Interview',
    targetExam: 'Tech / FAANG',
    description: 'Comprehensive software engineering and computer science curriculum covering Data Structures, Algorithms, and System Design.',
    category: 'technical',
    subjectsCount: 4,
    topicsCount: 16,
    icon: '💻',
    subjects: [
      {
        name: 'Data Structures & Algorithms',
        description: 'Core linear and non-linear data structures, time complexity',
        icon: '⚡',
        color: '#10b981',
        chapters: [
          {
            name: 'Arrays, Strings & Pointers',
            description: 'Two-pointer patterns, sliding window, and prefixes',
            topics: [
              { name: 'Sliding Window & Two Pointer Techniques', difficulty: 'medium', subtopics: ['Max subarray', 'Substring anagrams'] },
              { name: 'Binary Search On Answer Spaces', difficulty: 'hard', subtopics: ['Monotonic functions', 'Split array largest sum'] },
            ],
          },
          {
            name: 'Trees, Graphs & Dynamic Programming',
            description: 'DFS/BFS, shortest path, and recurrence relations',
            topics: [
              { name: 'Binary Tree Traversals & LCA', difficulty: 'medium', subtopics: ['Inorder', 'Preorder', 'Lowest common ancestor'] },
              { name: 'Graph Cycles & Topological Sort', difficulty: 'hard', subtopics: ["Kahn's algorithm", 'Bipartite matching'] },
              { name: '1D & 2D Dynamic Programming Patterns', difficulty: 'hard', subtopics: ['Knapsack', 'LCS', 'Memoization'] },
            ],
          },
        ],
      },
      {
        name: 'System Design & Scalability',
        description: 'Distributed architectures, caching, databases, and microservices',
        icon: '🌐',
        color: '#3b82f6',
        chapters: [
          {
            name: 'Distributed Systems Fundamentals',
            description: 'CAP theorem, load balancers, and consistent hashing',
            topics: [
              { name: 'Load Balancing & Reverse Proxies', difficulty: 'easy', subtopics: ['Round robin', 'Least connections'] },
              { name: 'Consistent Hashing & Partitioning', difficulty: 'medium', subtopics: ['Virtual nodes', 'Ring rebalancing'] },
              { name: 'Caching Strategies: Write-Through vs Write-Back', difficulty: 'medium', subtopics: ['Cache eviction', 'Redis'] },
            ],
          },
        ],
      },
      {
        name: 'Database Engineering & SQL',
        description: 'ACID guarantees, indexing strategies, normalization, and NoSQL',
        icon: '🗄️',
        color: '#8b5cf6',
        chapters: [
          {
            name: 'Relational Database Internals',
            description: 'B-Trees, isolation levels, and query optimization',
            topics: [
              { name: 'B-Tree & B+ Tree Indexing Mechanics', difficulty: 'medium', subtopics: ['Index seek vs scan'] },
              { name: 'Transaction Isolation Levels & Concurrency', difficulty: 'hard', subtopics: ['Read committed', 'Phantom reads', 'MVCC'] },
            ],
          },
        ],
      },
      {
        name: 'Operating Systems & Concurrency',
        description: 'Processes, threads, memory paging, and concurrency primitives',
        icon: '⚙️',
        color: '#f59e0b',
        chapters: [
          {
            name: 'Process Scheduling & Memory',
            description: 'Context switching, deadlocks, and virtual memory',
            topics: [
              { name: 'Virtual Memory & Page Replacement (LRU)', difficulty: 'medium', subtopics: ['Page tables', 'TLB'] },
              { name: 'Deadlock Conditions & Prevention (Banker Algorithm)', difficulty: 'medium', subtopics: ['Mutual exclusion', 'Hold and wait'] },
            ],
          },
        ],
      },
    ],
  },
];

/**
 * Clones a curated template into an independent, user-isolated syllabus plan.
 * All topics are strictly initialized to 'not_started', 0 study minutes, no notes, and 0 revisions.
 * Unique IDs are generated for all plan, subject, chapter, and topic nodes.
 */
export function cloneTemplateForUser(
  template: SyllabusTemplate,
  userId: string,
  customTitle?: string
): SyllabusPlan {
  const now = new Date().toISOString();
  const planId = generateSyllabusId('plan');

  const subjects: SyllabusSubject[] = (template.subjects || []).map((sub, sIdx) => {
    const subjectId = generateSyllabusId('subj');
    const chapters: SyllabusChapter[] = (sub.chapters || []).map((chap, cIdx) => {
      const chapterId = generateSyllabusId('chap');
      const topics: SyllabusTopic[] = (chap.topics || []).map((top) => {
        const topicId = generateSyllabusId('top');
        return {
          id: topicId,
          name: top.name,
          status: 'not_started',
          difficulty: top.difficulty || 'medium',
          notes: '',
          studyTimeMinutes: 0,
          targetDate: undefined,
          subtopics: top.subtopics ? [...top.subtopics] : [],
          revision1: { completed: false },
          revision2: { completed: false },
          revision3: { completed: false },
          lastRevisionDate: undefined,
          nextRevisionDate: undefined,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        };
      });

      return {
        id: chapterId,
        name: chap.name,
        description: chap.description || '',
        order: cIdx + 1,
        topics,
      };
    });

    return {
      id: subjectId,
      name: sub.name,
      description: sub.description || '',
      icon: sub.icon || '📚',
      color: sub.color || '#10b981',
      order: sIdx + 1,
      chapters,
    };
  });

  return {
    id: planId,
    userId,
    ownerUserId: userId,
    title: (customTitle || template.title).trim(),
    description: template.description || '',
    targetExam: template.targetExam || '',
    isDefault: true,
    subjects,
    createdAt: now,
    updatedAt: now,
  };
}
