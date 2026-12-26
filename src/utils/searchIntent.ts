export type SearchIntentReason =
  | 'explicit_opt_out'
  | 'explicit_request'
  | 'skill'
  | 'manual'
  | 'recency_live'
  | 'followup_search'
  | 'coding_or_math'
  | 'personal_or_workspace'
  | 'writing_or_creative'
  | 'conversational'
  | 'general_knowledge';

export type SearchTopic = 'general' | 'news' | 'finance';

export interface SearchHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
  hasSources?: boolean;
}

export interface SearchDecisionInput {
  message: string;
  history?: SearchHistoryTurn[];
  manualWebSearchEnabled?: boolean;
  skillId?: string | null;
}

export interface SearchDecision {
  shouldSearch: boolean;
  reason: SearchIntentReason;
  confidence: 'high' | 'medium' | 'low';
  topic: SearchTopic;
  explicitlyRequested: boolean;
}

const EXPLICIT_OPT_OUT_RE =
  /\b(don['’]?t|do not|dont|no|without|skip|never)\s+(?:use\s+)?(?:the\s+)?(?:web\s+)?(?:search|google|browsing|browse|internet|online)\b|\bfrom\s+(?:your\s+)?(?:own\s+)?knowledge\b|\boffline\s+(?:only|answer)\b|\bsearch\s+(?:mat|na|nahi)\s+kar(?:o|na)?\b|\bgoogle\s+(?:mat|na|nahi)\s+kar(?:o|na)?\b/i;

const EXPLICIT_SEARCH_REQUEST_RE =
  /\b(search\s+(?:the\s+)?(?:web|internet|online|google)|google\s+(?:it|this|that|for)|look\s+(?:it|this|that)\s+up\s*(?:online)?|find\s+(?:online|web)\s+sources?|check\s+online|verify\s+online|browse\s+(?:the\s+)?web|web\s+search|cite\s+(?:live\s+)?sources?|with\s+sources?|internet\s+(?:pe|par)\s+search|google\s+(?:pe|par)\s+(?:search|check|dekho)|web\s+(?:pe|par)\s+(?:search|dhundo|check))\b/i;

const PURE_GREETING_OR_ACK_RE =
  /^(hi|hello|hey|salam|assalam\s*o?\s*alaikum|aoa|yo|hiya|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you|what['’]?s\s+up|thanks?|thank\s+you|shukriya|ok|okay|cool|nice|great|awesome|got\s+it|bye|goodbye|allah\s+hafiz|hmm+|yes|no|sure|alright|theek\s+hai|acha|han|ji)[\s!.?,]*$/i;

const PURE_MATH_RE = /^[\d\s+\-*/().%=^,×÷]+$/;

const MATH_PROMPT_RE =
  /\b(calculate|compute|solve\s+for|derivative|integral|algebra|quadratic|factorial|percentage\s+of|what\s+is\s+\d+\s*[+\-*/×÷%^]\s*\d+|\d+\s*%\s+of\s+\d+|math\s+problem|equation)\b/i;

const PERSONAL_OR_WORKSPACE_RE =
  /\b(my\s+(?:project|projects|task|tasks|todo|reminder|reminders|note|notes|chat|chats|conversation|memory|memories|profile|resume|cv|essay|code|app|website|portfolio|file|files|doc|docs|schedule|meeting|plan|business|client|email|draft)|our\s+(?:project|chat|conversation|previous|last)|in\s+this\s+(?:chat|project|file|repo)|we\s+(?:discussed|built|made|talked)|previous\s+(?:message|chat|conversation)|last\s+(?:message|chat|turn)|mere\s+(?:project|task|chat|note|code|app|kaam|file)|meri\s+(?:chat|memory|file|draft|baat|reminder)|hamari\s+(?:chat|baat|discussion)|pichli\s+(?:chat|baat|message))\b/i;

const CODING_OR_TECHNICAL_RE =
  /(```|`[^`\n]+`|\b(debug|refactor|compile|typescript|javascript|python|react|nextjs|next\.js|tailwind|css|html|sql|regex|flexbox|grid|useeffect|usestate|async\/await|promise|function|component|hook|typescript\s+error|syntax\s+error|typeerror|referenceerror|null\s+pointer|stack\s+trace|unit\s+test|algorithm|big\s*o|data\s+structure|fix\s+this\s+code|write\s+(?:a|an|the)?\s*(?:function|script|class|query|component|hook|regex|sql|api|code|program|test)|explain\s+(?:this\s+)?code|how\s+does\s+.+\s+work\s+in\s+(?:js|ts|react|python|css|node|git))\b)/i;

const WRITING_OR_CREATIVE_RE =
  /^\s*(?:please\s+|can\s+you\s+|could\s+you\s+)?(write|draft|rewrite|rephrase|paraphrase|proofread|edit|polish|improve|shorten|expand|summarize|summarise|translate|convert|compose|brainstorm|generate)\s+(?:a|an|the|this|my|some|me\s+a)?\s*(email|letter|message|reply|caption|post|blog|essay|story|poem|song|script|speech|pitch|bio|tagline|slogan|summary|translation|urdu|english|roman\s+urdu|paragraph|sentence|text|outline|proposal|description|cover\s+letter|tweet|thread|linkedin)\b/i;

const LIVE_EXTERNAL_DOMAIN_RE =
  /\b(news|headlines?|khabar|khabrein|world\s+news|top\s+news|breaking\s+news|current\s+affairs|weather|forecast|mausam|temperature|rain\s+today|aqi|air\s+quality|price\s+of|prices\s+of|share\s+price|stock\s+price|stocks?|nasdaq|nyse|psx|kse|s&p\s*500|crypto\s+price|bitcoin\s+price|btc\s+price|eth\s+price|ethereum\s+price|gold\s+rate|silver\s+rate|dollar\s+rate|usd\s+to\s+pkr|pkr\s+rate|eur\s+to\s+usd|exchange\s+rate|petrol\s+price|fuel\s+price|forex|live\s+score|match\s+score|match\s+result|cricket\s+score|football\s+score|who\s+won\s+(?:the|today['’]?s|yesterday['’]?s)|elections?\s+results?|who\s+is\s+the\s+current\s+(?:ceo|president|prime\s+minister|pm|chairman|governor|minister|coach|mayor)|who\s+is\s+(?:currently\s+)?the\s+(?:ceo|president|prime\s+minister|pm)\s+of|latest\s+(?:version|release|update|model|firmware|news|iphone|android|ios|node|react|python|nextjs|next\.js|gemini|gpt|claude)|release\s+date\s+of|when\s+(?:does|did|is)\s+.+\s+(?:launch|release|come\s+out|air|play)|flight\s+status|open\s+now|outage|is\s+.+\s+down\s+(?:right\s+)?now|trending\s+(?:now|today))\b/i;

const STRONG_RECENCY_CUE_RE =
  /\b(today['’]?s|tonight['’]?s|yesterday['’]?s|breaking|right\s+now|as\s+of\s+today|this\s+week['’]?s|this\s+month['’]?s|just\s+released|just\s+announced|happening\s+now|aaj\s+ki|aaj\s+ka|taaza\s+khabar|taza\s+khabar|abhi\s+ka)\b|(آج کی|تازہ خبریں|تازہ خبر)/i;

const GENERAL_RECENCY_CUE_RE =
  /\b(today|tonight|yesterday|latest|recent|current|currently|this\s+week|this\s+month|this\s+year|202[5-9]|203\d|live|nowadays|aaj|kal|abhi)\b|(آج|ابھی|خبریں|خبر)/i;

const FOLLOWUP_PROMPT_RE =
  /^(and\s+|what\s+about|how\s+about|tell\s+me\s+more|more\s+details?|go\s+deeper|elaborate|any\s+updates?|source|sources|links?|who\s+else|why\??|when\??|where\??|aur\s+(?:batao|detail|kuch)|iske\s+baare\s+mein|in\s+[a-z\s]{2,20}\??$)/i;

const TIMELESS_KNOWLEDGE_RE =
  /^\s*(what\s+is|what\s+are|define|definition\s+of|meaning\s+of|explain|describe|how\s+does|how\s+to|why\s+do|why\s+does|why\s+is|who\s+(?:invented|discovered|wrote|painted|founded)|when\s+was\s+.+\s+(?:born|invented|built|founded|discovered)|difference\s+between|pros\s+and\s+cons\s+of|history\s+of)\b/i;

export function detectSearchTopic(message: string): SearchTopic {
  const q = message.toLowerCase();
  if (
    /\b(news|headline|headlines|breaking|khabar|khabrein|world\s+news|top\s+news|current\s+affairs|election|elections|war|summit|treaty|incident|protest|government|minister|president|prime\s+minister|outage|trending)\b/i.test(
      q,
    ) ||
    /(خبریں|خبر|تازہ)/.test(q)
  ) {
    return 'news';
  }
  if (
    /\b(stock|stocks|share\s+price|market|markets|nasdaq|nyse|psx|kse|s&p|crypto|bitcoin|btc|eth|ethereum|earnings|gdp|inflation|interest\s+rate|fed\s+rate|forex|exchange\s+rate|dollar\s+rate|usd\s+to\s+pkr|pkr\s+rate|gold\s+rate|silver\s+rate|oil\s+price|petrol\s+price|fuel\s+price|commodity|price\s+of|prices\s+of)\b/i.test(
      q,
    )
  ) {
    return 'finance';
  }
  return 'general';
}

function lastTurnWasSearchGrounded(history?: SearchHistoryTurn[]): boolean {
  if (!history || history.length === 0) return false;
  for (let i = history.length - 1; i >= Math.max(0, history.length - 2); i--) {
    const turn = history[i];
    if (turn.role === 'assistant') {
      if (turn.hasSources) return true;
      if (/\[\d+\]\s*|\*\*sources\*\*|https?:\/\//i.test(turn.content)) return true;
      return false;
    }
  }
  return false;
}

/**
 * Intelligent context-aware search intent engine:
 * "Think before searching, not search before thinking."
 */
export function decideWebSearch(input: SearchDecisionInput): SearchDecision {
  const raw = (input.message || '').trim();
  const q = raw.toLowerCase();
  const topic = detectSearchTopic(raw);

  if (raw.length < 3 || PURE_GREETING_OR_ACK_RE.test(raw)) {
    return {
      shouldSearch: false,
      reason: 'conversational',
      confidence: 'high',
      topic,
      explicitlyRequested: false,
    };
  }

  // 1. Explicit user opt-out always wins
  if (EXPLICIT_OPT_OUT_RE.test(q)) {
    return {
      shouldSearch: false,
      reason: 'explicit_opt_out',
      confidence: 'high',
      topic,
      explicitlyRequested: false,
    };
  }

  // 2. Explicit user request to search the web always wins
  if (EXPLICIT_SEARCH_REQUEST_RE.test(q)) {
    return {
      shouldSearch: true,
      reason: 'explicit_request',
      confidence: 'high',
      topic,
      explicitlyRequested: true,
    };
  }

  // 3. Dedicated /research skill explicitly requests grounded search
  if (input.skillId === 'research') {
    return {
      shouldSearch: true,
      reason: 'skill',
      confidence: 'high',
      topic,
      explicitlyRequested: true,
    };
  }

  // 4. Pure math / arithmetic never needs web search (even if manual toggle is on)
  if (PURE_MATH_RE.test(q)) {
    return {
      shouldSearch: false,
      reason: 'coding_or_math',
      confidence: 'high',
      topic,
      explicitlyRequested: false,
    };
  }

  // 5. Manual Web Search toggle enabled by user — respect it for non-trivial queries
  if (input.manualWebSearchEnabled === true) {
    return {
      shouldSearch: true,
      reason: 'manual',
      confidence: 'high',
      topic,
      explicitlyRequested: true,
    };
  }

  // 6. Strong explicit external/live signals (news, prices, scores, weather, current officeholders, latest releases)
  const hasLiveExternal = LIVE_EXTERNAL_DOMAIN_RE.test(q);
  const hasStrongRecency = STRONG_RECENCY_CUE_RE.test(q);
  const hasGeneralRecency = GENERAL_RECENCY_CUE_RE.test(q);
  const isPersonalOrWorkspace = PERSONAL_OR_WORKSPACE_RE.test(q);
  const isWritingOrCreative = WRITING_OR_CREATIVE_RE.test(q);
  const isCodingOrMath = CODING_OR_TECHNICAL_RE.test(q) || MATH_PROMPT_RE.test(q);

  // Guard personal/workspace prompts (e.g., "give me a quick update on my project" or "status of my task")
  if (isPersonalOrWorkspace && !hasLiveExternal && !hasStrongRecency) {
    return {
      shouldSearch: false,
      reason: 'personal_or_workspace',
      confidence: 'high',
      topic,
      explicitlyRequested: false,
    };
  }

  // Guard writing, rewriting, translation, summarization tasks
  if (isWritingOrCreative && !hasStrongRecency && !/\b(news|current\s+events|latest\s+stats)\b/i.test(q)) {
    return {
      shouldSearch: false,
      reason: 'writing_or_creative',
      confidence: 'high',
      topic,
      explicitlyRequested: false,
    };
  }

  // Guard coding/debugging/math tasks (even when words like "update", "current", "price", "rate" appear)
  const asksExternalRelease = /\b(latest\s+version|release\s+date|changelog|just\s+released|current\s+version\s+of|latest\s+(?:react|next\.?js|node\.?js|python|typescript|vite|tailwind|angular|vue|gemini|openai|claude)\s+(?:version|release|features?))\b/i.test(q);
  if (isCodingOrMath && !asksExternalRelease && !hasStrongRecency) {
    return {
      shouldSearch: false,
      reason: 'coding_or_math',
      confidence: 'high',
      topic,
      explicitlyRequested: false,
    };
  }

  // Live external topics or strong recency cues trigger web search
  if (hasLiveExternal || hasStrongRecency || asksExternalRelease) {
    return {
      shouldSearch: true,
      reason: 'recency_live',
      confidence: 'high',
      topic,
      explicitlyRequested: false,
    };
  }

  // Short follow-ups immediately after a grounded search turn stay grounded
  if (
    raw.split(/\s+/).length <= 12 &&
    FOLLOWUP_PROMPT_RE.test(raw) &&
    lastTurnWasSearchGrounded(input.history)
  ) {
    return {
      shouldSearch: true,
      reason: 'followup_search',
      confidence: 'medium',
      topic,
      explicitlyRequested: false,
    };
  }

  // General recency words only trigger search if the prompt looks like a real external factual query
  if (
    hasGeneralRecency &&
    !isPersonalOrWorkspace &&
    !isWritingOrCreative &&
    !isCodingOrMath &&
    /\b(who|what|when|where|how\s+much|price|rate|cost|score|winner|result|happened|update|status|event|schedule|release|launch|announcement|forecast|report|stats|data)\b/i.test(
      q,
    )
  ) {
    return {
      shouldSearch: true,
      reason: 'recency_live',
      confidence: 'medium',
      topic,
      explicitlyRequested: false,
    };
  }

  if (TIMELESS_KNOWLEDGE_RE.test(q)) {
    return {
      shouldSearch: false,
      reason: 'general_knowledge',
      confidence: 'high',
      topic,
      explicitlyRequested: false,
    };
  }

  return {
    shouldSearch: false,
    reason: 'conversational',
    confidence: 'medium',
    topic,
    explicitlyRequested: false,
  };
}
