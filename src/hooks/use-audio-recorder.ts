import { useState, useRef, useCallback, useEffect } from "react";
import { resampleToMonoWav } from "@/lib/audio-recorder";

export interface AudioRecorderState {
  isRecording: boolean;
  duration: number; // in seconds
  audioFile: File | null;
  audioUrl: string | null;
  volume: number; // 0 to 1
  error: string | null;
}

export function useAudioRecorder() {
  const [state, setState] = useState<AudioRecorderState>({
    isRecording: false,
    duration: 0,
    audioFile: null,
    audioUrl: null,
    volume: 0,
    error: null,
  });

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorNodeRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const isRecordingRef = useRef(false);

  // Real-time audio analyzer loop for volume & waveform
  const updateVolume = useCallback(() => {
    if (!analyserRef.current) return;
    const analyser = analyserRef.current;
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(dataArray);

    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) {
      sum += dataArray[i] ?? 0;
    }
    const avg = sum / dataArray.length;
    const normalized = Math.min(1, Math.max(0, avg / 128));

    setState((prev) => (prev.isRecording ? { ...prev, volume: normalized } : prev));
    animFrameRef.current = requestAnimationFrame(updateVolume);
  }, []);

  const startRecording = useCallback(async () => {
    try {
      if (state.audioUrl) {
        URL.revokeObjectURL(state.audioUrl);
      }
      setState({
        isRecording: false,
        duration: 0,
        audioFile: null,
        audioUrl: null,
        volume: 0,
        error: null,
      });

      // Request raw microphone stream (disable browser DSP that washes out synthetic artifacts)
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      mediaStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioContextRef.current = audioCtx;
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      source.connect(analyser);

      // Capture uncompressed mono PCM directly (avoiding lossy Opus transcoding)
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      pcmChunksRef.current = [];
      isRecordingRef.current = true;
      processor.onaudioprocess = (event) => {
        if (!isRecordingRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      sourceNodeRef.current = source;
      processorNodeRef.current = processor;
      silentGainRef.current = silentGain;
      analyserRef.current = analyser;

      const startTime = Date.now();
      timerRef.current = window.setInterval(() => {
        const elapsedSec = Math.floor((Date.now() - startTime) / 1000);
        setState((prev) => ({ ...prev, duration: elapsedSec }));
      }, 500);

      setState((prev) => ({ ...prev, isRecording: true, error: null }));
      animFrameRef.current = requestAnimationFrame(updateVolume);
    } catch (err) {
      isRecordingRef.current = false;
      const msg =
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Microphone access was denied. Please allow microphone permissions in your browser."
          : err instanceof Error
            ? err.message
            : "Failed to access microphone.";
      setState((prev) => ({ ...prev, error: msg, isRecording: false }));
    }
  }, [state.audioUrl, updateVolume]);

  const stopRecording = useCallback(async (): Promise<File | null> => {
    if (!isRecordingRef.current) {
      return null;
    }
    isRecordingRef.current = false;

    if (timerRef.current) clearInterval(timerRef.current);
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);

    processorNodeRef.current?.disconnect();
    silentGainRef.current?.disconnect();
    sourceNodeRef.current?.disconnect();
    processorNodeRef.current = null;
    silentGainRef.current = null;
    sourceNodeRef.current = null;

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    const audioCtx = audioContextRef.current;
    const sourceSampleRate = audioCtx?.sampleRate ?? 48000;
    const chunks = pcmChunksRef.current;
    pcmChunksRef.current = [];

    if (audioCtx && audioCtx.state !== "closed") {
      await audioCtx.close().catch(() => {});
    }
    audioContextRef.current = null;

    const totalSamples = chunks.reduce((acc, c) => acc + c.length, 0);
    if (totalSamples === 0) {
      setState((prev) => ({
        ...prev,
        isRecording: false,
        volume: 0,
        error: "No audio captured. Please speak for at least 1 second before stopping.",
      }));
      return null;
    }

    try {
      // Anti-aliased resample into 16 kHz mono 16-bit PCM WAV
      const wavBlob = await resampleToMonoWav(chunks, sourceSampleRate, 16000);
      const fileName = `live_voice_${new Date().toISOString().replace(/[:.]/g, "-")}.wav`;
      const file = new File([wavBlob], fileName, { type: "audio/wav" });
      const url = URL.createObjectURL(wavBlob);

      setState((prev) => ({
        ...prev,
        isRecording: false,
        audioFile: file,
        audioUrl: url,
        volume: 0,
      }));

      return file;
    } catch (err) {
      console.error("Error encoding recorded audio to WAV:", err);
      setState((prev) => ({
        ...prev,
        isRecording: false,
        volume: 0,
        error: "Failed to encode recorded audio.",
      }));
      return null;
    }
  }, []);

  const resetRecording = useCallback(() => {
    isRecordingRef.current = false;
    pcmChunksRef.current = [];
    if (state.audioUrl) {
      URL.revokeObjectURL(state.audioUrl);
    }
    processorNodeRef.current?.disconnect();
    silentGainRef.current?.disconnect();
    sourceNodeRef.current?.disconnect();
    processorNodeRef.current = null;
    silentGainRef.current = null;
    sourceNodeRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (timerRef.current) clearInterval(timerRef.current);
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);

    setState({
      isRecording: false,
      duration: 0,
      audioFile: null,
      audioUrl: null,
      volume: 0,
      error: null,
    });
  }, [state.audioUrl]);

  useEffect(() => {
    return () => {
      isRecordingRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      processorNodeRef.current?.disconnect();
      silentGainRef.current?.disconnect();
      sourceNodeRef.current?.disconnect();
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (audioContextRef.current && audioContextRef.current.state !== "closed") {
        audioContextRef.current.close().catch(() => {});
      }
    };
  }, []);

  return {
    ...state,
    analyserNode: analyserRef.current,
    startRecording,
    stopRecording,
    resetRecording,
  };
}
