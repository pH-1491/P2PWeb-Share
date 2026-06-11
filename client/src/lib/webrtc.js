export function createPeerConnection() {
  return new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
  });
}

export async function makeOffer(peer) {
  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  return offer;
}

export async function acceptOffer(peer, offer) {
  await peer.setRemoteDescription(new RTCSessionDescription(offer));
  const answer = await peer.createAnswer();
  await peer.setLocalDescription(answer);
  return answer;
}

export async function acceptAnswer(peer, answer) {
  await peer.setRemoteDescription(new RTCSessionDescription(answer));
}

export async function addIceCandidate(peer, candidate) {
  if (!candidate) return;
  await peer.addIceCandidate(new RTCIceCandidate(candidate));
}
