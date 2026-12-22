// Web Audio API recording and standard PCM WAV encoder.
// Resamples captured mono audio to 16-bit PCM WAV (default 16 kHz)
// using OfflineAudioContext for anti-aliased resampling.

export function encodeFloat32ToWav(samples: Float32Array, sampleRate = 16000): Blob {
  const numChannels = 1; // mono for speech ML models
  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const bufferSize = 44 + dataSize;

  const arrayBuffer = new ArrayBuffer(bufferSize);
  const view = new DataView(arrayBuffer);

  // Write RIFF chunk header
  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, "WAVE");

  // Write fmt sub-chunk
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
  view.setUint16(20, 1, true); // AudioFormat (1 = PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // BitsPerSample (16)

  // Write data sub-chunk
  writeString(view, 36, "data");
  view.setUint32(40, dataSize, true);

  // Write PCM audio samples (clamped -1.0 to 1.0 -> 16-bit signed integer)
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    const int16 = s < 0 ? s * 0x8000 : s * 0x7fff;
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Blob([view], { type: "audio/wav" });
}

export async function resampleToMonoWav(
  chunks: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate = 16000,
): Promise<Blob> {
  const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
  if (totalLength === 0) {
    return encodeFloat32ToWav(new Float32Array(0), targetSampleRate);
  }

  const merged = new Float32Array(totalLength);
  let writeOffset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, writeOffset);
    writeOffset += chunk.length;
  }

  if (sourceSampleRate === targetSampleRate) {
    return encodeFloat32ToWav(merged, targetSampleRate);
  }

  // Anti-aliased resampling via OfflineAudioContext instead of naive linear interpolation.
  const targetLength = Math.max(1, Math.round((totalLength * targetSampleRate) / sourceSampleRate));
  const offlineCtx = new OfflineAudioContext(1, targetLength, targetSampleRate);
  const srcBuffer = offlineCtx.createBuffer(1, totalLength, sourceSampleRate);
  srcBuffer.copyToChannel(merged, 0);
  const srcNode = offlineCtx.createBufferSource();
  srcNode.buffer = srcBuffer;
  srcNode.connect(offlineCtx.destination);
  srcNode.start(0);
  const rendered = await offlineCtx.startRendering();
  return encodeFloat32ToWav(rendered.getChannelData(0), targetSampleRate);
}

export async function audioBufferToWav(buffer: AudioBuffer, targetSampleRate = 16000): Promise<Blob> {
  const channelData = buffer.getChannelData(0);
  return resampleToMonoWav([channelData], buffer.sampleRate, targetSampleRate);
}

function writeString(view: DataView, offset: number, string: string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}
