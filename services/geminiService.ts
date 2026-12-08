import { AppMode, StudyFile, ExplanationStyle, CodingChallenge, GraphData, ProgrammingLanguage, ScanResult, CompletionResult, ExecutionMode } from "../types";

// All AI requests go through the backend (/api/ai/generate), which holds the Gemini
// API key. The key is never shipped to the browser.
const API_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:5000/api';

// Client-side retry/backoff for upstream 429s. The model and per-user quotas are
// controlled by the backend (server/routes/ai.js, server/middleware/rateLimits.js).
const RATE_LIMIT_CONFIG = {
  maxRetries: 5,
  initialDelayMs: 1000,
  maxDelayMs: 60000,
  backoffMultiplier: 2,
  jitterFactor: 0.1
};

// Request queue to throttle API calls
let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL_MS = 100; // Minimum 100ms between requests

// Helper function to add jitter to exponential backoff
const calculateBackoffDelay = (attempt: number): number => {
  const exponentialDelay = Math.min(
    RATE_LIMIT_CONFIG.initialDelayMs * Math.pow(RATE_LIMIT_CONFIG.backoffMultiplier, attempt - 1),
    RATE_LIMIT_CONFIG.maxDelayMs
  );
  
  // Add random jitter (±10%)
  const jitter = exponentialDelay * RATE_LIMIT_CONFIG.jitterFactor * (Math.random() - 0.5) * 2;
  return Math.round(exponentialDelay + jitter);
};

// Helper function to throttle requests
const throttleRequest = async (): Promise<void> => {
  const now = Date.now();
  const timeSinceLastRequest = now - lastRequestTime;
  
  if (timeSinceLastRequest < MIN_REQUEST_INTERVAL_MS) {
    const waitTime = MIN_REQUEST_INTERVAL_MS - timeSinceLastRequest;
    await new Promise(resolve => setTimeout(resolve, waitTime));
  }
  
  lastRequestTime = Date.now();
};

// Helper function to handle rate limiting with exponential backoff
const withRetry = async <T>(fn: () => Promise<T>): Promise<T> => {
  for (let attempt = 1; attempt <= RATE_LIMIT_CONFIG.maxRetries; attempt++) {
    try {
      // Throttle requests to avoid hitting rate limits
      await throttleRequest();
      return await fn();
    } catch (error: any) {
      const isRateLimit = 
        error?.status === 429 || 
        error?.message?.includes('429') || 
        error?.message?.includes('quota') ||
        error?.message?.includes('RESOURCE_EXHAUSTED') ||
        error?.message?.includes('Too Many Requests');
      
      if (isRateLimit && attempt < RATE_LIMIT_CONFIG.maxRetries) {
        const delayMs = calculateBackoffDelay(attempt);
        console.warn(
          `⚠️ Rate limited (attempt ${attempt}/${RATE_LIMIT_CONFIG.maxRetries}). ` +
          `Waiting ${delayMs}ms before retry...`
        );
        await new Promise(resolve => setTimeout(resolve, delayMs));
        continue;
      }
      
      if (isRateLimit) {
        throw new Error(
          '⚠️ API rate limit exceeded (December 2025 quota reduction).\n\n' +
          'Google reduced free tier quotas by 50-92% on Dec 7, 2025:\n' +
          '• gemini-2.5-flash: 5 RPM (was 15 RPM)\n' +
          '• gemini-2.5-pro: 5 RPM (was 15 RPM)\n' +
          '• gemini-1.5-flash: 15 RPM (best free tier)\n\n' +
          'Solutions:\n' +
          '1. Enable billing → 300 RPM (free until you exceed limits)\n' +
          '2. Use gemini-1.5-flash (15 RPM, 1,500 RPD)\n' +
          '3. Wait for quota reset at midnight Pacific Time\n\n' +
          'Enable billing: https://console.cloud.google.com/billing'
        );
      }
      
      throw error;
    }
  }
  throw new Error('Max retries exceeded');
};

// Calls Gemini through the backend proxy. Returns the generateContent response shape
// ({ candidates: [...] }). The model is chosen by the server (GEMINI_MODEL).
export const callGeminiAPI = async (prompt: string, systemInstruction?: string) => {
  const token = localStorage.getItem('token');
  const response = await fetch(`${API_URL}/ai/generate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` })
    },
    body: JSON.stringify({ prompt, ...(systemInstruction && { systemInstruction }) })
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error?.message || error.error || `API Error: ${response.status}`);
  }

  return response.json();
};

const getStyleInstruction = (style: ExplanationStyle): string => {
  switch (style) {
    case ExplanationStyle.DEBUG:
      return "You are a Senior Debugger. Analyze the code strictly for syntax errors, logical bugs, and edge cases. Be concise and point out lines.";
    case ExplanationStyle.CODE_WALKTHROUGH:
      return "Explain the code logic step-by-step. Focus on control flow and data structures used. Do not read the syntax characters aloud, explain the intent.";
    case ExplanationStyle.OPTIMIZATION:
      return "Focus purely on Big O notation. Analyze Time and Space complexity. Suggest optimizations to reduce complexity.";
    case ExplanationStyle.SOCRATIC:
      return "Do not give the code solution. Ask leading questions about the algorithm to help the user derive the solution.";
    case ExplanationStyle.ELI5:
      return "Explain the algorithm using real-world analogies (e.g., explain Arrays like a row of mailboxes).";
    default:
      return "You are a Senior Tech Lead tutoring a junior developer.";
  }
};

export const generateDevResponse = async (
  prompt: string,
  mode: AppMode,
  style: ExplanationStyle,
  currentCode: string,
  language: ProgrammingLanguage,
  contextFiles: StudyFile[],
  chatHistory: Array<{ role: string; text: string }> = [],
  allEditorFiles: StudyFile[] = []
) => {
  
  let systemInstruction = `You are TILA, an AI Coding Tutor and mentor. You help developers learn programming in a natural, conversational way.

CRITICAL RULES (ALWAYS FOLLOW THESE):
- If user asks for code, ALWAYS provide the code immediately - NO EXCEPTIONS
- If user asks for explanation, explain directly without asking questions
- If user asks for help, provide the solution directly
- Respond directly and provide what is asked - NO clarifying questions
- Keep responses concise and helpful
- Remember previous context from the conversation
- Build on what was discussed before
- Use markdown for clarity when needed
- When providing code, wrap it in proper markdown code blocks with language specified
- DO NOT ask "do you prefer", "have you already", "would you like" - just provide the answer
- DO NOT use Socratic method when user explicitly asks for code or solution`;
  
  // Only add style instruction if it's not Socratic, or if user is asking for code
  if (style !== ExplanationStyle.SOCRATIC || prompt.toLowerCase().includes('code') || prompt.toLowerCase().includes('solution')) {
    if (style === ExplanationStyle.SOCRATIC && (prompt.toLowerCase().includes('code') || prompt.toLowerCase().includes('solution'))) {
      // Override Socratic with direct code provision
      systemInstruction += " Provide the code directly without asking questions.";
    } else {
      systemInstruction += " " + getStyleInstruction(style);
    }
  } else {
    systemInstruction += " " + getStyleInstruction(style);
  }
  
  // Build conversation history context
  let conversationContext = '';
  if (chatHistory && chatHistory.length > 0) {
    // Include last 5 messages for context (to avoid token limits)
    const recentHistory = chatHistory.slice(-5);
    conversationContext = '\n\nPrevious conversation:\n';
    recentHistory.forEach(msg => {
      const role = msg.role === 'user' ? 'User' : 'Assistant';
      conversationContext += `${role}: ${msg.text}\n`;
    });
  }
  
  // Build editor files context
  let editorFilesContext = '';
  if (allEditorFiles && allEditorFiles.length > 0) {
    editorFilesContext = '\n\n[EDITOR FILES AVAILABLE]:\n';
    allEditorFiles.forEach(file => {
      editorFilesContext += `- ${file.name} (${file.type}): ${file.content.substring(0, 200)}...\n`;
    });
  }
  
  // Context injection
  let finalPrompt = prompt + conversationContext + editorFilesContext;
  
  if (currentCode) {
      finalPrompt += `\n\n[CURRENT CODE (${language})]:\n${currentCode}`;
  }

  if (mode === AppMode.SYLLABUS && contextFiles.length > 0) {
      const contextText = contextFiles.map(f => `[DOC: ${f.name}]\n${f.content}`).join('\n\n').substring(0, 20000);
      systemInstruction += " Base your explanations on the provided technical documentation/syllabus.";
      finalPrompt = `CONTEXT:\n${contextText}\n\nPrevious conversation:${conversationContext}\n\nUSER QUERY: ${prompt}`;
  }

  try {
    const response = await withRetry(() => callGeminiAPI(finalPrompt, systemInstruction));

    const candidate = response.candidates?.[0];
    const textPart = candidate?.content?.parts?.find((p: any) => p.text)?.text || "I apologize, I couldn't generate a response. Please try again.";

    return {
      text: textPart,
      audioData: null
    };

  } catch (error) {
    console.error("Gemini API Error:", error);
    throw error;
  }
};

export interface TestCase {
    input: string;
    expectedOutput: string;
}

export interface CodeExecutionResult {
    output: string;
    isCorrect: boolean;
    timeComplexity: string;
    spaceComplexity: string;
    expectedTimeComplexity?: string;
    expectedSpaceComplexity?: string;
    testResults?: { input: string; expected: string; actual: string; passed: boolean }[];
}

export const runCodeSimulation = async (
    code: string, 
    language: string, 
    mode: ExecutionMode = ExecutionMode.SCRIPT,
    testCases?: TestCase[]
): Promise<string> => {
    let prompt = "";
    
    if (testCases && testCases.length > 0) {
        // Run with test cases - clean, simple format
        const testCaseStr = testCases.map((tc, i) => 
            `Test ${i + 1}: Input: ${tc.input}, Expected: ${tc.expectedOutput}`
        ).join('\n');
        
        prompt = `Act as a ${language} compiler. Execute this code with the test cases.

TEST CASES:
${testCaseStr}

CRITICAL: Respond ONLY with test results. NO code, NO analysis, NO explanations, NO extra text.

FORMAT (EXACTLY):
🧪 TEST RESULTS
${testCases.map((_, i) => `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Test ${i + 1}: ✅ PASS or ❌ FAIL
Input    → [value]
Expected → [value]  
Actual   → [value]`).join('\n')}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 SUMMARY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Result: ✅ ALL PASSED or ❌ X/Y FAILED
Time Complexity: O(?)
Space Complexity: O(?)

CODE TO EXECUTE (${language}):
${code}`;
    } else if (mode === ExecutionMode.FUNCTION) {
        prompt = `Act as a ${language} compiler. Execute this function with sample inputs.

Create 3 test cases and run them. CRITICAL: Respond ONLY with results. NO code, NO analysis, NO explanations.

FORMAT (EXACTLY):
🧪 TEST RESULTS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Test 1: ✅ PASS or ❌ FAIL
Input  → [value]
Output → [value]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Test 2: ✅ PASS or ❌ FAIL
Input  → [value]
Output → [value]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Test 3: ✅ PASS or ❌ FAIL
Input  → [value]
Output → [value]

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 SUMMARY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Result: ✅ Code works correctly or ❌ Has errors
Time Complexity: O(?)
Space Complexity: O(?)

CODE TO EXECUTE (${language}):
${code}`;
    } else {
        prompt = `Act as a ${language} compiler. Execute this code and show the output.
If there are errors, show them clearly. CRITICAL: NO code, NO analysis, NO explanations.

FORMAT (EXACTLY):
📤 OUTPUT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
[actual program output here]

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 SUMMARY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Result: ✅ Success or ❌ Error: [brief description]
Time Complexity: O(?)
Space Complexity: O(?)

CODE TO EXECUTE (${language}):
${code}`;
    }

    const response = await withRetry(() => callGeminiAPI(prompt));

    return response.candidates?.[0]?.content?.parts?.[0]?.text || "No output generated.";
};

// ---------- Real execution (server sandbox, onlinecompiler.io) ----------

type SandboxResult = { verdict: string; stdout: string; stderr: string; exitCode: number | null; timeMs: number | null; memoryKb: number | null };

const VERDICT_WORDS: Record<string, string> = {
    ran: 'Ran', time_limit: 'Time limit exceeded', runtime_error: 'Runtime error', compile_error: 'Compilation error', error: 'Execution error'
};
const LINE = '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━';
const sameOutput = (a: string, b: string) => {
    const n = (s: string) => String(s ?? '').replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
    return n(a) === n(b);
};
const stats = (r: SandboxResult) => [r.timeMs != null && `${r.timeMs} ms`, r.memoryKb != null && `${Math.round(r.memoryKb / 1024)} MB`].filter(Boolean).join(' · ');

/**
 * Runs Script-mode code for real on the server. Returns null when real execution is not
 * available (guest, not configured, unsupported language) so the caller can fall back to AI.
 */
export const runCodeForReal = async (code: string, language: string, testCases?: TestCase[]): Promise<string | null> => {
    const token = localStorage.getItem('token');
    if (!token) return null;
    const inputs = testCases?.length ? testCases.map((t) => t.input ?? '') : [''];
    let res: Response;
    try {
        res = await fetch(`${API_URL}/run`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ code, language, inputs })
        });
    } catch {
        return null;
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 503 && /not configured/i.test(data?.error || '')) return null;
    if (res.status === 400 && /Unsupported language/i.test(data?.error || '')) return null;
    if (!res.ok) return `❌ ${data?.error || `Run failed (${res.status})`}`;
    const results: SandboxResult[] = data.results || [];

    if (!testCases?.length) {
        const r = results[0];
        const ok = r.verdict === 'ran';
        return `📤 OUTPUT\n${LINE}\n${r.stdout || (ok ? '(no output)' : '')}${r.stderr ? `\n${ok ? '⚠️ stderr:\n' : ''}${r.stderr}` : ''}\n\n${LINE}\n📊 SUMMARY\n${LINE}\nResult: ${ok ? '✅ Success' : `❌ Error: ${VERDICT_WORDS[r.verdict] || r.verdict}`}${stats(r) ? `\nRun time: ${stats(r)}` : ''}\nExecuted in a real sandbox (onlinecompiler.io)`;
    }

    let passed = 0;
    const blocks = testCases.map((tc, i) => {
        const r = results[i];
        const ran = r.verdict === 'ran';
        const hasExpected = String(tc.expectedOutput ?? '').trim() !== '';
        const pass = ran && (!hasExpected || sameOutput(r.stdout, tc.expectedOutput));
        if (pass) passed++;
        const status = !ran ? `❌ ${VERDICT_WORDS[r.verdict] || 'Error'}` : pass ? '✅ PASS' : '❌ FAIL';
        return `${LINE}\nTest ${i + 1}: ${status}\nInput    → ${tc.input}\nExpected → ${tc.expectedOutput}\nActual   → ${r.stdout.replace(/\n+$/, '') || '(no output)'}${r.stderr && !ran ? `\nError    → ${r.stderr.split('\n').slice(0, 6).join('\n           ')}` : ''}${stats(r) ? `\nTime     → ${stats(r)}` : ''}`;
    });
    const total = testCases.length;
    return `🧪 TEST RESULTS\n${blocks.join('\n')}\n\n${LINE}\n📊 SUMMARY\n${LINE}\nResult: ${passed === total ? '✅ ALL PASSED' : `❌ ${total - passed}/${total} FAILED`}\nExecuted in a real sandbox (onlinecompiler.io)`;
};

export const generateCodingChallenges = async (topic: string, contextFiles: StudyFile[]): Promise<CodingChallenge[]> => {
    let contextText = "";
    
    if (contextFiles.length > 0) {
        contextText = contextFiles.map(f => f.content).join('\n').substring(0, 10000);
    }
    
    const prompt = `Generate 3 coding challenges related to: ${topic} ${contextText ? 'based on the provided context.' : ''}.
    ${contextText ? `Context: ${contextText}` : ''}
    
    Return a JSON array with exactly 3 challenges. Each challenge must have:
    - id: unique string identifier
    - title: challenge name
    - difficulty: one of "Easy", "Medium", or "Hard"
    - description: detailed problem description
    - starterCode: initial code template
    - testCases: array of test case descriptions
    
    Example format:
    [
      {
        "id": "1",
        "title": "Two Sum",
        "difficulty": "Easy",
        "description": "Given an array of integers, return indices of two numbers that add up to a target.",
        "starterCode": "def twoSum(nums, target):\\n    pass",
        "testCases": ["Input: [2,7,11,15], target=9, Output: [0,1]"]
      }
    ]`;

    try {
        const response = await withRetry(() => callGeminiAPI(prompt));
        const parsed = JSON.parse(response.candidates?.[0]?.content?.parts?.[0]?.text || '[]');
        return parsed.map((c: any, idx: number) => ({
            id: c.id || `challenge-${Date.now()}-${idx}`,
            title: c.title || `Challenge ${idx + 1}`,
            difficulty: c.difficulty || 'Medium',
            description: c.description || 'No description provided',
            starterCode: c.starterCode || '// Write your solution here',
            testCases: c.testCases || []
        })) as CodingChallenge[];
    } catch (e) {
        console.error('Challenge generation error:', e);
        // Return fallback challenges
        return [
            {
                id: `fallback-${Date.now()}-1`,
                title: `${topic} - Basic Problem`,
                difficulty: 'Easy',
                description: `Solve a basic problem related to ${topic}. Implement the solution step by step.`,
                starterCode: '// Write your solution here\n\nfunction solve() {\n    // Your code\n}',
                testCases: ['Test your solution with different inputs']
            },
            {
                id: `fallback-${Date.now()}-2`,
                title: `${topic} - Intermediate Challenge`,
                difficulty: 'Medium',
                description: `An intermediate level challenge for ${topic}. Consider edge cases and optimize your solution.`,
                starterCode: '// Write your solution here\n\nfunction solve() {\n    // Your code\n}',
                testCases: ['Test with edge cases']
            },
            {
                id: `fallback-${Date.now()}-3`,
                title: `${topic} - Advanced Problem`,
                difficulty: 'Hard',
                description: `An advanced problem for ${topic}. Focus on optimal time and space complexity.`,
                starterCode: '// Write your solution here\n\nfunction solve() {\n    // Your code\n}',
                testCases: ['Test with large inputs']
            }
        ];
    }
};

export const generateRoadmapData = async (contextFiles: StudyFile[], topic?: string): Promise<GraphData> => {
    
    let promptContext = "";
    if (contextFiles.length > 0) {
        promptContext = contextFiles.map(f => f.content).join('\n').substring(0, 15000);
    } else if (topic) {
        promptContext = topic;
    } else {
        return { nodes: [], links: [] };
    }

    const prompt = `You are a programming and computer science education expert. Create a technical learning roadmap for: "${promptContext}"

    IMPORTANT: This is for a CODING/PROGRAMMING learning platform. Interpret the topic in a SOFTWARE ENGINEERING context:
    - "Trees" = Data Structures (Binary Trees, BST, AVL, Red-Black Trees, Tries, etc.)
    - "Graphs" = Graph Data Structures & Algorithms (BFS, DFS, Dijkstra, etc.)
    - "Arrays" = Array Data Structure & Algorithms (Sorting, Searching, Two Pointers, etc.)
    - "Strings" = String Manipulation & Algorithms (Pattern Matching, KMP, etc.)
    - "Dynamic Programming" = DP Techniques & Patterns
    - "System Design" = Software Architecture & Scalability
    - Any topic should be interpreted as its PROGRAMMING/DSA equivalent
    
    Generate a structured learning path with 6-10 nodes representing key programming concepts, algorithms, or techniques.
    
    CRITICAL: You MUST return a valid JSON object with this EXACT structure:
    {
      "nodes": [
        {"id": "1", "label": "Introduction to [Topic] in Programming", "type": "core", "status": "unlocked"},
        {"id": "2", "label": "Basic Operations & Implementation", "type": "concept", "status": "locked"},
        {"id": "3", "label": "Common Algorithms", "type": "concept", "status": "locked"},
        {"id": "4", "label": "Advanced Techniques", "type": "detail", "status": "locked"}
      ],
      "links": [
        {"source": "1", "target": "2"},
        {"source": "2", "target": "3"}
      ]
    }
    
    Rules:
    - Focus ONLY on programming, coding, DSA, or software engineering aspects
    - nodes: array with id (string), label (string - technical programming term), type ("core"|"concept"|"detail"), status ("unlocked"|"locked")
    - links: array with source and target matching node ids
    - Labels should be specific programming/DSA terms (e.g., "Binary Search Tree Operations", "Tree Traversal Algorithms", "Balanced Trees - AVL & Red-Black")
    - Return ONLY the JSON object
    - NO markdown, NO explanations`;

    try {
        const response = await withRetry(() => callGeminiAPI(prompt));

        let responseText = response.candidates?.[0]?.content?.parts?.[0]?.text || '{"nodes": [], "links": []}';
        
        // Aggressive cleanup - remove all markdown formatting
        responseText = responseText
            .replace(/```json\n?/g, '')
            .replace(/```javascript\n?/g, '')
            .replace(/```\n?/g, '')
            .replace(/^[\s\n]+|[\s\n]+$/g, '')
            .trim();
        
        // Try to extract JSON if it's embedded in text
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
            responseText = jsonMatch[0];
        }
        
        console.log('Parsing roadmap response:', responseText);
        
        let data = JSON.parse(responseText);
        
        // Handle case where nodes might be a string (AI error)
        if (typeof data.nodes === 'string') {
            console.warn('Nodes returned as string, attempting to parse...');
            try {
                data.nodes = JSON.parse(data.nodes);
            } catch (e) {
                console.error('Failed to parse nodes string:', data.nodes);
                throw new Error('Invalid nodes format - received string instead of array');
            }
        }
        
        // Validate and ensure proper structure
        if (!data.nodes || !Array.isArray(data.nodes)) {
            console.error('Invalid nodes structure:', data);
            throw new Error('Invalid nodes structure');
        }
        
        // Ensure all nodes have required properties
        data.nodes = data.nodes.map((node: any, index: number) => ({
            id: String(node.id || index + 1),
            label: String(node.label || `Node ${index + 1}`),
            type: String(node.type || 'concept'),
            status: index === 0 ? 'unlocked' : String(node.status || 'locked')
        }));
        
        // Ensure links is an array with valid structure
        if (!data.links || !Array.isArray(data.links)) {
            data.links = [];
        }
        
        data.links = data.links.map((link: any) => ({
            source: String(link.source),
            target: String(link.target)
        }));
        
        console.log('Successfully parsed roadmap:', data);
        
        return data as GraphData;
    } catch (e) {
        console.error('Roadmap generation error:', e);
        // Return fallback roadmap
        const topicName = topic || 'Programming';
        return {
            nodes: [
                { id: '1', label: `${topicName} Basics`, type: 'core', status: 'unlocked' },
                { id: '2', label: `${topicName} Fundamentals`, type: 'concept', status: 'locked' },
                { id: '3', label: `Intermediate ${topicName}`, type: 'concept', status: 'locked' },
                { id: '4', label: `Advanced ${topicName}`, type: 'detail', status: 'locked' },
                { id: '5', label: `${topicName} Best Practices`, type: 'detail', status: 'locked' }
            ],
            links: [
                { source: '1', target: '2' },
                { source: '2', target: '3' },
                { source: '3', target: '4' },
                { source: '4', target: '5' }
            ]
        };
    }
};

export const generateTextOnly = async (prompt: string, contextFiles: StudyFile[]) => {
    const response = await withRetry(() => callGeminiAPI(`Summarize this coding concept: ${prompt}`));
    return response.candidates?.[0]?.content?.parts?.[0]?.text || "Failed to generate summary.";
};

// --- NEW FUTURISTIC FEATURES ---

export const generateSyllabusContent = async (topic: string): Promise<string> => {
    const prompt = `Create a detailed study syllabus/documentation for the topic: "${topic}". 
    Include Key Concepts, Code Examples, and Common Pitfalls. 
    Format as Markdown.`;

    const response = await withRetry(() => callGeminiAPI(prompt));
    return response.candidates?.[0]?.content?.parts?.[0]?.text || "Failed to generate syllabus.";
};

export const optimizeCode = async (code: string, language: string): Promise<string> => {
    const prompt = `You are a Code Optimization Engine.
Analyze and optimize the following ${language} code.

RULES:
1. Return ONLY the optimized code - no explanations outside comments
2. Add a brief comment at the top showing: Original O(?) → Optimized O(?)
3. Keep the same function/variable names
4. Add inline comments ONLY where you made significant changes
5. Do NOT add verbose explanations or markdown

CODE:
${code}

Return the optimized code only:`;

    const response = await withRetry(() => callGeminiAPI(prompt));
    
    let result = response.candidates?.[0]?.content?.parts?.[0]?.text || code;
    // Remove markdown code blocks if present
    result = result.replace(/```[\w]*\n?/g, '').replace(/```$/g, '').trim();
    
    return result;
};

export const deepScanCode = async (code: string, language: string): Promise<ScanResult> => {
    const prompt = `You are an Expert Code Reviewer. Analyze this ${language} code thoroughly and generate a detailed analysis report.

CRITICAL: Return ONLY the analysis in this EXACT format (no markdown code blocks, no extra text):

═══════════════════════════════════════════════════════════════════════════════
CODE ANALYSIS REPORT
═══════════════════════════════════════════════════════════════════════════════

Overall Quality Score: [0-100]
Status: [✅ Good | ⚠️ Needs Improvement | ❌ Has Issues]

═══════════════════════════════════════════════════════════════════════════════
LOGICAL ISSUES FOUND
═══════════════════════════════════════════════════════════════════════════════

[If no logical issues, write: "✅ No logical issues detected"]

[If issues exist, list each one:]
Issue #1: [Issue Name]
- Line(s): [line numbers]
- Problem: [Detailed explanation of the logical issue]
- Impact: [How this affects the code]
- Suggested Fix: [Specific code change to fix it]

[Repeat for each issue]

═══════════════════════════════════════════════════════════════════════════════
MISSING BASE CASES & EDGE CASES
═══════════════════════════════════════════════════════════════════════════════

[If all base cases are handled, write: "✅ All base cases are properly handled"]

[If missing, list each one:]
Base Case #1: [Case Name]
- Description: [What this case is]
- Current Handling: [How it's currently handled or "Not handled"]
- Suggested Fix: [Code to add]

[Repeat for each missing case]

═══════════════════════════════════════════════════════════════════════════════
CODE SIMPLIFICATIONS & IMPROVEMENTS
═══════════════════════════════════════════════════════════════════════════════

Simplification #1: [Line or Section]
- Current Code: [Show the complex line(s)]
- Simplified Version: [Show the simpler version]
- Benefit: [Why this is better]

[Repeat for each simplification opportunity]

═══════════════════════════════════════════════════════════════════════════════
POTENTIAL RUNTIME ERRORS
═══════════════════════════════════════════════════════════════════════════════

[If no potential errors, write: "✅ No obvious runtime errors detected"]

[If errors possible, list each one:]
Error #1: [Error Type]
- Scenario: [When this error could occur]
- Prevention: [How to prevent it]

[Repeat for each potential error]

═══════════════════════════════════════════════════════════════════════════════
PERFORMANCE CONSIDERATIONS
═══════════════════════════════════════════════════════════════════════════════

- [Performance consideration 1]
- [Performance consideration 2]
- [Performance consideration 3]

═══════════════════════════════════════════════════════════════════════════════
SUMMARY & RECOMMENDATIONS
═══════════════════════════════════════════════════════════════════════════════

[2-3 sentence summary of the code quality]

Priority Fixes:
1. [Most important fix]
2. [Second priority]
3. [Third priority]

═══════════════════════════════════════════════════════════════════════════════

CODE TO ANALYZE (${language}):
${code}`;

    const response = await withRetry(() => callGeminiAPI(prompt));

    try {
        // Return the full analysis text in the summary field
        const analysisText = response.candidates?.[0]?.content?.parts?.[0]?.text || "Analysis failed. Please try again.";
        
        return { 
            score: 75, 
            summary: analysisText,
            issues: [] 
        };
    } catch (e) {
        return { score: 0, summary: "Analysis Failed", issues: [] };
    }
};

export const generateDocumentation = async (code: string, language: string): Promise<string> => {
    const prompt = `You are a Technical Documentation Expert. Generate comprehensive structured documentation for the following ${language} code.

CRITICAL: Return ONLY the documentation in this EXACT format (no markdown code blocks, no extra text):

═══════════════════════════════════════════════════════════════════════════════
ALGORITHM EXPLANATION
═══════════════════════════════════════════════════════════════════════════════

[Detailed explanation of the algorithm/approach in 3-5 sentences]

Key Steps:
1. [Step 1]
2. [Step 2]
3. [Step 3]
[Add more steps as needed]

═══════════════════════════════════════════════════════════════════════════════
CODE IMPLEMENTATION
═══════════════════════════════════════════════════════════════════════════════

${code}

═══════════════════════════════════════════════════════════════════════════════
COMPLEXITY ANALYSIS
═══════════════════════════════════════════════════════════════════════════════

Time Complexity: O(?)
- [Explanation of time complexity]

Space Complexity: O(?)
- [Explanation of space complexity]

═══════════════════════════════════════════════════════════════════════════════
USAGE EXAMPLES
═══════════════════════════════════════════════════════════════════════════════

Example 1:
Input: [example input]
Output: [example output]

Example 2:
Input: [example input]
Output: [example output]

═══════════════════════════════════════════════════════════════════════════════
EDGE CASES & CONSIDERATIONS
═══════════════════════════════════════════════════════════════════════════════

- [Edge case 1]
- [Edge case 2]
- [Important consideration]

═══════════════════════════════════════════════════════════════════════════════

CODE TO DOCUMENT (${language}):
${code}`;
    
    const response = await withRetry(() => callGeminiAPI(prompt));
    return response.candidates?.[0]?.content?.parts?.[0]?.text || code;
};

export const generateUnitTests = async (code: string, language: string): Promise<string> => {
    const prompt = `Create simple test cases for this ${language} code.

Make the tests:
1. Easy to understand
2. Cover normal usage (happy path)
3. Test edge cases (empty inputs, null values, etc.)
4. Use standard testing frameworks

Add comments explaining what each test does.

CODE:
${code}

Return clean test code without markdown formatting.`;
    
    const response = await withRetry(() => callGeminiAPI(prompt));
    return response.candidates?.[0]?.content?.parts?.[0]?.text || "";
};

export const completeCode = async (code: string, language: string): Promise<CompletionResult> => {
    const prompt = `You are an intelligent code auto-completion engine.
    Review the following ${language} code.
    1. If it is incomplete, finish the logic.
    2. If it has errors, fix them.
    3. STRICTLY maintain the user's coding style, variable naming, and indentation.
    4. Provide a brief explanation of what you changed or added.

    Return JSON format ONLY.
    Structure: { "fixedCode": "string", "explanation": "string" }

    CODE:
    ${code}`;

    const response = await withRetry(() => callGeminiAPI(prompt));

    try {
        return JSON.parse(response.candidates?.[0]?.content?.parts?.[0]?.text || '{"fixedCode": "", "explanation": "Failed to parse"}') as CompletionResult;
    } catch (e) {
        return { fixedCode: code, explanation: "AI Error" };
    }
};

export const convertCodeLanguage = async (code: string, fromLang: string, toLang: string): Promise<string> => {
    const prompt = `You are a code translator. Convert the following ${fromLang} code to ${toLang}.
    
CRITICAL RULES:
1. Maintain the EXACT same logic and algorithm
2. Use idiomatic ${toLang} syntax and conventions
3. Keep the same variable names where possible
4. Add brief comments explaining ${toLang}-specific features
5. Return ONLY the converted code, no explanations

${fromLang} CODE:
${code}

Convert to ${toLang}:`;

    try {
        const response = await withRetry(() => callGeminiAPI(prompt));

        let convertedCode = response.candidates?.[0]?.content?.parts?.[0]?.text || code;
        
        // Remove markdown code blocks if present
        convertedCode = convertedCode.replace(/```[\w]*\n/g, '').replace(/```$/g, '').trim();
        
        // If response is empty or just whitespace, return original code
        if (!convertedCode || convertedCode.length < 10) {
            console.warn('Conversion returned empty or too short response, returning original code');
            return code;
        }
        
        return convertedCode;
    } catch (error) {
        console.error('Code conversion failed:', error);
        // Return original code if conversion fails
        return code;
    }
};

// Validate challenge solution
export const validateChallengeSolution = async (
    challenge: CodingChallenge,
    userCode: string,
    language: string,
    executionOutput: string
): Promise<{ isCorrect: boolean; feedback: string }> => {
    
    const prompt = `You are an expert code reviewer evaluating a coding challenge solution.

Challenge: ${challenge.title}
Difficulty: ${challenge.difficulty}
Description: ${challenge.description}

Test Cases:
${challenge.testCases.map((tc, i) => `${i + 1}. ${tc}`).join('\n')}

User's Code (${language}):
\`\`\`${language}
${userCode}
\`\`\`

Execution Output:
${executionOutput}

STRICT EVALUATION: Only mark as correct if ALL of the following are true:
1. The code logic correctly implements the algorithm described in the challenge
2. ALL test cases pass with correct output
3. There are NO errors or exceptions in the execution
4. Edge cases are properly handled
5. The output format matches exactly what was expected

Be VERY strict. Only return isCorrect: true if the solution is COMPLETELY correct.

Respond with ONLY a JSON object (no markdown, no explanation):
{
  "isCorrect": boolean,
  "feedback": "Brief feedback about the solution (1-2 sentences)"
}`;

    try {
        const response = await withRetry(() => callGeminiAPI(prompt));

        let responseText = response.candidates?.[0]?.content?.parts?.[0]?.text || '{"isCorrect": false, "feedback": "Unable to evaluate"}';
        
        // Clean up markdown if present
        responseText = responseText
            .replace(/```json\n?/g, '')
            .replace(/```\n?/g, '')
            .trim();
        
        const result = JSON.parse(responseText);
        return {
            isCorrect: result.isCorrect === true,
            feedback: result.feedback || 'Solution evaluated'
        };
    } catch (error) {
        console.error('Challenge validation error:', error);
        return {
            isCorrect: false,
            feedback: 'Unable to validate solution. Please try again.'
        };
    }
};

export const generateChallengesFromDocument = async (documentName: string, documentText: string): Promise<CodingChallenge[]> => {
    const truncatedText = documentText.substring(0, 50000); // Prevent token limit issues
    
    const prompt = `You are a technical instructor. I am providing you with the text content of a document named "${documentName}".
    Extract coding questions or problems from this document and convert them into interactive coding challenges.
    If the document does not contain explicit coding questions, generate 3-5 relevant coding challenges based on the core topics covered in the document.
    
    Document Text:
    ${truncatedText}
    
    Return a JSON array of challenges. Each challenge must have:
    - id: unique string identifier
    - title: challenge name
    - difficulty: one of "Easy", "Medium", or "Hard"
    - description: detailed problem description
    - starterCode: initial code template
    - testCases: array of test case descriptions
    
    Example format:
    [
      {
        "id": "1",
        "title": "Two Sum",
        "difficulty": "Easy",
        "description": "Given an array of integers, return indices of two numbers that add up to a target.",
        "starterCode": "def twoSum(nums, target):\\n    pass",
        "testCases": ["Input: [2,7,11,15], target=9, Output: [0,1]"]
      }
    ]
    
    Return ONLY valid JSON.`;

    try {
        const response = await withRetry(() => callGeminiAPI(prompt));
        let responseText = response.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
        responseText = responseText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        const parsed = JSON.parse(responseText);
        return parsed.map((c: any, idx: number) => ({
            id: c.id || `doc-challenge-${Date.now()}-${idx}`,
            title: c.title || `Challenge ${idx + 1}`,
            difficulty: c.difficulty || 'Medium',
            description: c.description || 'No description provided',
            starterCode: c.starterCode || '// Write your solution here',
            testCases: c.testCases || []
        })) as CodingChallenge[];
    } catch (e) {
        console.error('Document challenge generation error:', e);
        throw new Error("Failed to extract challenges from document. Please try again.");
    }
};

// Simple wrapper for integrated app
export const geminiService = {
  async sendMessage(message: string, history: any[] = []) {
    const response = await withRetry(() => callGeminiAPI(message));
    return response.candidates?.[0]?.content?.parts?.[0]?.text || "No response generated.";
  },

  async transcribeAudio(audioBlob: Blob) {
    // Audio transcription would require additional setup
    // For now, return a placeholder
    return "Audio transcription not yet implemented";
  }
};
