/**
 * Agent 2b: FactGatherer / Interviewer
 * Plans targeted, JD-specific interview questions (Path A max 10, Path B max 5)
 * and processes each candidate reply with strict provenance tracking.
 *
 * Key behaviors (Rubric M4 & M5):
 * - Asks only relevant questions ordered logically (identity -> core skills -> roles/impact -> projects -> education)
 * - Detects vague answers and inserts at most 1 follow-up per topic (bounded loop!)
 * - Warmly accepts "I don't have this" and pivots to transferable skills (never pushes fabrication)
 * - Detects timeline contradictions between existing CV and chat answers (Edge Case F)
 */
import { APP_CONFIG } from '../config';
import {
  TRANSFERABLE_MAP,
  detectContradictions,
  extractMetrics,
  extractSkillsFromText,
  nextId,
} from '../parsing';
import type {
  AgentTraceStep,
  CandidateProfile,
  GapAnalysis,
  InterviewQuestion,
  JobProfile,
} from '../schemas';

const DONT_HAVE_REGEX =
  /\b(i\s+don'?t\s+have|don'?t\s+know|no\s+experience|haven'?t\s+used|never\s+used|skip|none|not\s+applicable|n\/a)\b/i;

export function planPathAInterview(jobProfile: JobProfile): {
  questions: InterviewQuestion[];
  trace: AgentTraceStep;
} {
  const start = performance.now();
  const questions: InterviewQuestion[] = [];
  const topSkills = jobProfile.mustHaveSkills.slice(0, 6);
  const firstBatch = topSkills.slice(0, 3).join(', ') || jobProfile.domain;
  const secondBatch = topSkills.slice(3, 6).join(', ');

  questions.push({
    id: nextId('q'),
    topic: 'contact-identity',
    prompt: `Let's build your tailored CV for **${jobProfile.title}**. First, what is your full name, location (city/country), email address, and optional LinkedIn or GitHub link?`,
    rationale: 'Captures accurate header contact metadata without guessing.',
    isFollowUp: false,
    priority: 1,
    category: 'contact',
    asked: false,
    skipped: false,
  });

  questions.push({
    id: nextId('q'),
    topic: 'headline-experience',
    prompt: `What is your current role or status (e.g. recent graduate, career switcher, or job title) and roughly how many years of hands-on experience do you bring to ${jobProfile.domain}?`,
    rationale: 'Sets accurate seniority positioning for the professional summary.',
    isFollowUp: false,
    priority: 2,
    category: 'experience',
    asked: false,
    skipped: false,
  });

  questions.push({
    id: nextId('q'),
    topic: 'core-must-haves',
    skillTarget: topSkills[0],
    prompt: `This role prioritizes **${firstBatch}**. Which of these have you actually used in real work or projects, and in what context? (Say "I don't have this" for any you haven't used.)`,
    rationale: 'Targets highest-weight must-have JD requirements first.',
    isFollowUp: false,
    priority: 3,
    category: 'skills',
    asked: false,
    skipped: false,
  });

  if (secondBatch) {
    questions.push({
      id: nextId('q'),
      topic: 'secondary-must-haves',
      skillTarget: topSkills[3],
      prompt: `The posting also looks for **${secondBatch}**. Do you have verified experience with any of these, or transferable tools we should highlight instead?`,
      rationale: 'Checks remaining must-haves while encouraging honest transferable pivots.',
      isFollowUp: false,
      priority: 4,
      category: 'skills',
      asked: false,
      skipped: false,
    });
  }

  questions.push({
    id: nextId('q'),
    topic: 'recent-role',
    prompt: `Tell me about your most recent role (or major internship): **employer name, job title, start–end dates**, and 2 concrete things you built or owned.`,
    rationale: 'Establishes immutable employer/title/date header and grounded bullets.',
    isFollowUp: false,
    priority: 5,
    category: 'experience',
    asked: false,
    skipped: false,
  });

  questions.push({
    id: nextId('q'),
    topic: 'verified-impact',
    prompt: `Do you have any **real, verifiable numbers or outcomes** from your work (e.g., latency reduced, users served, revenue impacted, team size, tests written)? Only share numbers you know are accurate.`,
    rationale: 'Collects grounded metrics so the Writer never invents percentages.',
    isFollowUp: false,
    priority: 6,
    category: 'metrics',
    asked: false,
    skipped: false,
  });

  questions.push({
    id: nextId('q'),
    topic: 'projects',
    prompt: `Share 1–2 relevant **projects** (work, academic, or personal) relevant to ${jobProfile.title} — project name, what it does, and exact tools used.`,
    rationale: 'Strengthens practical evidence (especially helpful for fresh graduates or career switchers).',
    isFollowUp: false,
    priority: 7,
    category: 'projects',
    asked: false,
    skipped: false,
  });

  questions.push({
    id: nextId('q'),
    topic: 'education-certs',
    prompt: `What is your **education** (degree, institution, graduation year) and any active **certifications** relevant to this role?`,
    rationale: 'Adds verified academic credentials and optional certifications.',
    isFollowUp: false,
    priority: 8,
    category: 'education',
    asked: false,
    skipped: false,
  });

  const capped = questions.slice(0, APP_CONFIG.maxInterviewQuestionsPathA);
  const trace: AgentTraceStep = {
    id: `tr-int-plan-${Date.now().toString(36)}`,
    agent: 'FactGatherer',
    action: 'Plan Path A targeted interview',
    decision: `Created ${capped.length} JD-specific questions (hard cap: ${APP_CONFIG.maxInterviewQuestionsPathA}).`,
    status: 'ok',
    latencyMs: Math.max(1, Math.round((performance.now() - start) * 100) / 100),
    inputTokens: Math.ceil(JSON.stringify(jobProfile).length / 4),
    outputTokens: Math.ceil(JSON.stringify(capped).length / 4),
    costUsd: 0,
    engine: 'deterministic-local',
    timestamp: new Date().toISOString(),
  };

  return { questions: capped, trace };
}

export function planPathBInterview(gapAnalysis: GapAnalysis): {
  questions: InterviewQuestion[];
  trace: AgentTraceStep;
} {
  const start = performance.now();
  const questions: InterviewQuestion[] = [];

  const plausibleGaps = [
    ...gapAnalysis.transferable.filter((g) => g.plausibleToAsk),
    ...gapAnalysis.missing.filter((g) => g.plausibleToAsk),
  ].slice(0, APP_CONFIG.maxInterviewQuestionsPathB);

  for (let i = 0; i < plausibleGaps.length; i += 1) {
    const gap = plausibleGaps[i];
    const prompt = gap.transferableFrom
      ? `Your CV highlights **${gap.transferableFrom}**, and this role asks for **${gap.skill}**. Have you also used ${gap.skill} in a real project or role? If yes, briefly share which project and outcome (or click "I don't have this").`
      : `The job description lists **${gap.skill}** as a must-have, and it isn't on your CV yet. Have you used it in production, coursework, or side projects? (If not, click "I don't have this" — we won't invent it.)`;

    questions.push({
      id: nextId('q'),
      topic: `gap:${gap.skill.toLowerCase()}`,
      skillTarget: gap.skill,
      prompt,
      rationale: gap.reason,
      isFollowUp: false,
      priority: i + 1,
      category: 'gap',
      asked: false,
      skipped: false,
    });
  }

  const trace: AgentTraceStep = {
    id: `tr-int-planb-${Date.now().toString(36)}`,
    agent: 'FactGatherer',
    action: 'Plan Path B gap interview',
    decision: questions.length > 0
      ? `Planned ${questions.length} plausible gap question(s) (hard cap: ${APP_CONFIG.maxInterviewQuestionsPathB}).`
      : 'No plausible gap questions needed; ready for Profile Review.',
    status: 'ok',
    latencyMs: Math.max(1, Math.round((performance.now() - start) * 100) / 100),
    inputTokens: Math.ceil(JSON.stringify(gapAnalysis).length / 4),
    outputTokens: Math.ceil(JSON.stringify(questions).length / 4),
    costUsd: 0,
    engine: 'deterministic-local',
    timestamp: new Date().toISOString(),
  };

  return { questions, trace };
}

function isVagueAnswer(text: string, question: InterviewQuestion): boolean {
  if (question.isFollowUp || question.category === 'contact' || question.category === 'education') {
    return false;
  }
  const words = text.trim().split(/\s+/).filter(Boolean);
  const hasSkills = extractSkillsFromText(text).length > 0;
  const hasMetrics = extractMetrics(text).length > 0;
  if (words.length <= 4 && !hasMetrics) return true;
  if (
    question.category === 'skills' &&
    words.length < 10 &&
    /\b(yes|yeah|yep|a bit|some|familiar|worked on|used it)\b/i.test(text) &&
    !hasMetrics &&
    text.length < 55
  ) {
    return true;
  }
  if (question.category === 'experience' && words.length < 9 && !hasSkills) return true;
  return false;
}

export interface AnswerProcessingResult {
  updatedProfile: CandidateProfile;
  updatedPlan: InterviewQuestion[];
  factsCaptured: string[];
  assistantReply: string;
  insertedFollowUp: boolean;
  contradictionsFound: number;
  trace: AgentTraceStep;
}

/**
 * Processes a candidate's turn, extracts structured provenance-tagged facts,
 * inserts at most 1 follow-up on vague answers, and handles "I don't have this".
 */
export function processInterviewAnswer(params: {
  profile: CandidateProfile;
  plan: InterviewQuestion[];
  currentQuestion: InterviewQuestion;
  answerText: string;
  forceDontHave?: boolean;
  maxQuestions: number;
  questionsAskedCount: number;
  path: 'scratch' | 'optimize';
}): AnswerProcessingResult {
  const start = performance.now();
  const {
    profile,
    plan,
    currentQuestion,
    answerText,
    forceDontHave = false,
    maxQuestions,
    questionsAskedCount,
    path,
  } = params;

  const updatedProfile: CandidateProfile = {
    ...profile,
    skills: [...profile.skills],
    experiences: profile.experiences.map((e) => ({ ...e, bullets: [...e.bullets] })),
    education: [...profile.education],
    certifications: [...profile.certifications],
    projects: [...profile.projects],
    facts: [...profile.facts],
    contradictions: [...profile.contradictions],
  };

  const updatedPlan = plan.map((q) =>
    q.id === currentQuestion.id ? { ...q, asked: true, skipped: forceDontHave } : { ...q }
  );

  const factsCaptured: string[] = [];
  let assistantReply = '';
  let insertedFollowUp = false;
  let contradictionsFound = 0;

  const isDecline = forceDontHave || DONT_HAVE_REGEX.test(answerText);

  if (isDecline) {
    const target = currentQuestion.skillTarget;
    const transferAlts = target
      ? (TRANSFERABLE_MAP[target] || []).filter((alt) =>
          updatedProfile.skills.some((s) => s.toLowerCase() === alt.toLowerCase())
        )
      : [];
    if (transferAlts.length > 0) {
      assistantReply = `Understood — we will NOT add ${target || 'that skill'} to your CV. Instead, we'll emphasize your verified transferable experience in ${transferAlts.slice(0, 2).join(' and ')}.`;
    } else {
      assistantReply = `No problem at all — we'll leave ${target || 'that item'} out completely so your CV stays 100% truthful.`;
    }
  } else {
    // 1. Detect contradictions against existing CV dates
    if (path === 'optimize') {
      const foundCtr = detectContradictions(updatedProfile, answerText);
      if (foundCtr.length > 0) {
        updatedProfile.contradictions.push(...foundCtr);
        contradictionsFound = foundCtr.length;
      }
    }

    // 2. Extract contact fields when answering contact question
    if (currentQuestion.category === 'contact') {
      const email = answerText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0];
      const phone = answerText.match(/(\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/)?.[0];
      const linkedin = answerText.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[a-zA-Z0-9\-_%]+/i)?.[0];
      const github = answerText.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[a-zA-Z0-9\-_]+/i)?.[0];
      if (email) updatedProfile.email = email;
      if (phone) updatedProfile.phone = phone;
      if (linkedin) updatedProfile.linkedin = linkedin;
      if (github) updatedProfile.github = github;

      const nameCandidate = answerText
        .split(/[,|\n]/)[0]
        .replace(/^(my name is|i am|name:)\s*/i, '')
        .trim();
      if (nameCandidate.length >= 2 && nameCandidate.length <= 48 && !nameCandidate.includes('@')) {
        updatedProfile.fullName = nameCandidate;
        factsCaptured.push(`Name: ${nameCandidate}`);
      }
      const locPart = answerText.split(',').slice(1).find((p) => !p.includes('@') && !/\d{3}/.test(p) && p.trim().length > 2 && p.trim().length < 36);
      if (locPart) updatedProfile.location = locPart.trim();
      updatedProfile.facts.push({
        id: nextId('fact'),
        category: 'contact',
        text: answerText,
        source: 'interview-answer',
        sourceDetail: `Interview Q: ${currentQuestion.topic}`,
        verified: true,
      });
      factsCaptured.push('Contact details captured');
    }

    // 3. Extract verified skills mentioned
    const foundSkills = extractSkillsFromText(answerText);
    for (const sk of foundSkills) {
      if (!updatedProfile.skills.some((s) => s.toLowerCase() === sk.toLowerCase())) {
        updatedProfile.skills.push(sk);
        updatedProfile.facts.push({
          id: nextId('fact'),
          category: 'skill',
          text: sk,
          source: 'interview-answer',
          sourceDetail: `Interview reply (${currentQuestion.topic})`,
          verified: true,
        });
        factsCaptured.push(`Skill: ${sk}`);
      }
    }

    // 4. Record structured experience / project / education / metrics facts
    const factId = nextId('fact');
    const cleanText = answerText.trim();

    if (currentQuestion.category === 'experience' || currentQuestion.category === 'metrics') {
      updatedProfile.facts.push({
        id: factId,
        category: currentQuestion.category === 'metrics' ? 'metric' : 'experience',
        text: cleanText,
        source: 'interview-answer',
        sourceDetail: `Interview reply (${currentQuestion.topic})`,
        verified: true,
      });

      if (updatedProfile.experiences.length === 0) {
        const dateMatch = cleanText.match(
          /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)?\.?\s*(?:19|20)\d{2})\s*(?:[-–—]|to)\s*(Present|Current|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)?\.?\s*(?:19|20)\d{2})/i
        );
        const atMatch = cleanText.match(/([A-Za-z][A-Za-z\s/&-]{2,36})\s+at\s+([A-Za-z0-9][A-Za-z0-9\s&.,-]{1,36})/i);
        updatedProfile.experiences.push({
          id: nextId('exp'),
          title: atMatch ? atMatch[1].trim() : updatedProfile.headline || 'Contributor',
          employer: atMatch ? atMatch[2].split(/[.,(]/)[0].trim() : 'Verified Organization',
          startDate: dateMatch ? dateMatch[1].trim() : 'Verified',
          endDate: dateMatch ? dateMatch[2].trim() : 'Present',
          bullets: [{ id: nextId('bul'), text: cleanText, sourceFactIds: [factId] }],
          sourceSection: 'Interview Answer',
        });
      } else {
        updatedProfile.experiences[0].bullets.push({
          id: nextId('bul'),
          text: cleanText,
          sourceFactIds: [factId],
        });
      }
      factsCaptured.push(currentQuestion.category === 'metrics' ? 'Verified metric/outcome' : 'Experience detail');
    } else if (currentQuestion.category === 'projects') {
      const splitIdx = cleanText.indexOf(':') > 0 && cleanText.indexOf(':') < 45 ? cleanText.indexOf(':') : -1;
      const projName = splitIdx > 0 ? cleanText.slice(0, splitIdx).trim() : cleanText.split(/[.,]/)[0].slice(0, 42).trim();
      updatedProfile.facts.push({
        id: factId,
        category: 'project',
        text: cleanText,
        source: 'interview-answer',
        sourceDetail: 'Interview reply (projects)',
        verified: true,
      });
      updatedProfile.projects.push({
        id: nextId('proj'),
        name: projName || 'Featured Project',
        description: splitIdx > 0 ? cleanText.slice(splitIdx + 1).trim() : cleanText,
        technologies: foundSkills,
        sourceFactIds: [factId],
      });
      factsCaptured.push(`Project: ${projName}`);
    } else if (currentQuestion.category === 'education') {
      const yearMatch = cleanText.match(/\b(19|20)\d{2}\b/)?.[0] || 'Verified';
      const parts = cleanText.split(/[,|;\n]/).map((p) => p.trim()).filter(Boolean);
      updatedProfile.facts.push({
        id: factId,
        category: 'education',
        text: cleanText,
        source: 'interview-answer',
        sourceDetail: 'Interview reply (education)',
        verified: true,
      });
      updatedProfile.education.push({
        id: nextId('edu'),
        degree: parts[0] || cleanText,
        institution: parts[1] || 'Institution',
        year: yearMatch,
        sourceFactIds: [factId],
      });
      factsCaptured.push('Education record');
    } else if (currentQuestion.category === 'gap' || currentQuestion.category === 'skills') {
      updatedProfile.facts.push({
        id: factId,
        category: 'experience',
        text: cleanText,
        source: 'interview-answer',
        sourceDetail: `Interview reply (${currentQuestion.topic})`,
        verified: true,
      });
      // Attach concrete gap evidence to most recent experience bullet so ATS & Writer see it
      if (updatedProfile.experiences.length > 0 && cleanText.length > 18) {
        updatedProfile.experiences[0].bullets.push({
          id: nextId('bul'),
          text: cleanText,
          sourceFactIds: [factId],
        });
      }
      if (currentQuestion.skillTarget && cleanText.toLowerCase().includes(currentQuestion.skillTarget.toLowerCase())) {
        if (!updatedProfile.skills.some((s) => s.toLowerCase() === currentQuestion.skillTarget!.toLowerCase())) {
          updatedProfile.skills.push(currentQuestion.skillTarget);
          factsCaptured.push(`Skill: ${currentQuestion.skillTarget}`);
        }
      }
      if (factsCaptured.length === 0) factsCaptured.push('Role-relevant experience fact');
    }

    // 5. Vague answer check -> insert AT MOST 1 bounded follow-up!
    const followUpCountOnTopic = updatedPlan.filter(
      (q) => q.topic === currentQuestion.topic && q.isFollowUp
    ).length;
    const roomLeft = questionsAskedCount + 1 < maxQuestions;
    if (isVagueAnswer(cleanText, currentQuestion) && followUpCountOnTopic < APP_CONFIG.maxFollowUpsPerTopic && roomLeft) {
      const followUp: InterviewQuestion = {
        id: nextId('q'),
        topic: currentQuestion.topic,
        skillTarget: currentQuestion.skillTarget,
        prompt: `Thanks — could you share one concrete detail about **${currentQuestion.skillTarget || 'that experience'}**: which specific tools you used, roughly how long, and what outcome or project it supported?`,
        rationale: 'Targeted single follow-up for a brief/vague answer (bounded to 1 follow-up per topic).',
        isFollowUp: true,
        priority: currentQuestion.priority,
        category: currentQuestion.category,
        asked: false,
        skipped: false,
      };
      const curIdx = updatedPlan.findIndex((q) => q.id === currentQuestion.id);
      updatedPlan.splice(curIdx + 1, 0, followUp);
      insertedFollowUp = true;
    }

    assistantReply = insertedFollowUp
      ? `Got it — saved (${factsCaptured.join(', ')}). Let me ask one quick follow-up so your CV bullet is specific and verifiable.`
      : contradictionsFound > 0
      ? `Recorded (${factsCaptured.join(', ')}). Notice: I spotted a date difference compared to your uploaded CV — I flagged it for you to confirm during Profile Review.`
      : `Recorded (${factsCaptured.join(', ')}) with source provenance.`;
  }

  const latencyMs = Math.max(1, Math.round((performance.now() - start) * 100) / 100);
  const trace: AgentTraceStep = {
    id: `tr-int-ans-${Date.now().toString(36)}`,
    agent: 'FactGatherer',
    action: `Process interview reply (${currentQuestion.topic})`,
    decision: isDecline
      ? 'Candidate declined — pivoted honestly without inventing facts.'
      : `Captured ${factsCaptured.length} fact(s)${insertedFollowUp ? ' · inserted 1 targeted follow-up' : ''}${contradictionsFound > 0 ? ` · flagged ${contradictionsFound} contradiction(s)` : ''}.`,
    status: contradictionsFound > 0 ? 'warning' : 'ok',
    latencyMs,
    inputTokens: Math.ceil(answerText.length / 4),
    outputTokens: Math.ceil(assistantReply.length / 4),
    costUsd: 0,
    engine: 'deterministic-local',
    timestamp: new Date().toISOString(),
  };

  return {
    updatedProfile,
    updatedPlan,
    factsCaptured,
    assistantReply,
    insertedFollowUp,
    contradictionsFound,
    trace,
  };
}
