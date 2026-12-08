// ElevenLabs Conversational AI Service
// The agent id is a public identifier (restrict its allowed domains in the ElevenLabs
// dashboard). The API key stays on the backend; TTS goes through /api/ai/tts.
const API_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:5000/api';
const AGENT_ID = (import.meta as any).env?.VITE_ELEVENLABS_AGENT_ID || '';

// Get the agent ID for embedding
export const getAgentId = () => AGENT_ID;

// Legacy TTS function for non-conversational use
export const textToSpeech = async (text: string): Promise<Blob | null> => {
  try {
    const token = localStorage.getItem('token');
    const response = await fetch(`${API_URL}/ai/tts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` })
      },
      body: JSON.stringify({ text })
    });

    if (!response.ok) throw new Error(`API error: ${response.statusText}`);
    return await response.blob();
  } catch (error) {
    console.error('TTS error:', error);
    return null;
  }
};

export const playAudioBlob = (audioBlob: Blob) => {
  const url = URL.createObjectURL(audioBlob);
  const audio = new Audio(url);
  audio.play();
  audio.onended = () => URL.revokeObjectURL(url);
};

// Legacy Speech Recognition
export const startSpeechRecognition = (
  onResult: (transcript: string) => void,
  onEnd: () => void
): any => {
  const SpeechRecognitionAPI = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SpeechRecognitionAPI) return null;

  const recognition = new SpeechRecognitionAPI();
  recognition.continuous = true;
  recognition.interimResults = false;
  recognition.lang = 'en-US';
  recognition.onresult = (event: any) => {
    onResult(event.results[event.results.length - 1][0].transcript);
  };
  recognition.onend = onEnd;
  recognition.start();
  return recognition;
};
