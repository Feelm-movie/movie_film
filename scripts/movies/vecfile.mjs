// 영화 벡터를 작은 이진 파일로 담고 꺼낸다. lib/server/localEngine.ts가 같은 형식을 읽는다.
// 형식 (data/local/movies.vec.bin): [영화 수 N개의 Float32 배율][N × 차원 개의 Int8 값]
// 값 = Int8 × 배율. 배율 = 그 영화 벡터의 가장 큰 절댓값 / 127.
// float32를 base64 글로 담던 때(37,608편 103MB, GitHub 파일 한도 100MB 초과)보다 5분의 1 크기(19MB)다.
export function packVectors(flat, n, dims) {
  const buf = Buffer.alloc(n * 4 + n * dims);
  const scales = new Float32Array(buf.buffer, buf.byteOffset, n);
  const q = new Int8Array(buf.buffer, buf.byteOffset + n * 4, n * dims);
  for (let i = 0; i < n; i++) {
    let max = 0;
    for (let d = 0; d < dims; d++) max = Math.max(max, Math.abs(flat[i * dims + d]));
    const s = max / 127 || 1;
    scales[i] = s;
    for (let d = 0; d < dims; d++) q[i * dims + d] = Math.round(flat[i * dims + d] / s);
  }
  return buf;
}

export function unpackVectors(buf, n, dims) {
  const bytes = Uint8Array.from(buf); // 정렬된 새 버퍼
  const scales = new Float32Array(bytes.buffer, 0, n);
  const q = new Int8Array(bytes.buffer, n * 4, n * dims);
  const flat = new Float32Array(n * dims);
  for (let i = 0; i < n; i++) for (let d = 0; d < dims; d++) flat[i * dims + d] = q[i * dims + d] * scales[i];
  return flat;
}
