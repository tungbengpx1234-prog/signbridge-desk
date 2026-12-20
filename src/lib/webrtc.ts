import { api } from "./api";
import { buildIceTrickleFragment } from "./formatters";

export interface WebRTCConnectOptions {
  model: string;
  continuous: boolean;
  avatar: string;
  useMic: boolean;
  cameraDeviceId?: string;
  onLocalStream: (stream: MediaStream) => void;
  onAvatarStream: (stream: MediaStream) => void;
  onEvent: (event: Record<string, unknown>) => void;
  onConnectionState?: (state: RTCPeerConnectionState) => void;
}

export class SignBridgeWebRTC {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private callUrl: string | null = null;
  private clientSecret: string | null = null;
  private pendingCandidates: Array<RTCIceCandidate | null> = [];

  async connect(opts: WebRTCConnectOptions): Promise<{ secretId: string }> {
    await this.disconnect();

    const modalities: Array<"slr" | "asr" | "slg"> = opts.useMic
      ? ["slr", "asr", "slg"]
      : ["slr", "slg"];

    const secretResp = await api.createRealtimeSecret({
      model: opts.model,
      continuous: opts.continuous,
      avatar: opts.avatar,
      modalities,
    });
    this.clientSecret = secretResp.client_secret.value;

    const videoConstraint: MediaTrackConstraints = {
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 24, max: 30 },
      ...(opts.cameraDeviceId ? { deviceId: { exact: opts.cameraDeviceId } } : {}),
    };

    const media = await navigator.mediaDevices.getUserMedia({
      audio: opts.useMic,
      video: videoConstraint,
    });
    this.localStream = media;
    opts.onLocalStream(media);

    const pc = new RTCPeerConnection({
      iceServers: secretResp.ice_servers?.length
        ? secretResp.ice_servers
        : [{ urls: ["stun:stun.cloudflare.com:3478"] }],
    });
    this.pc = pc;

    const dc = pc.createDataChannel("sign-speak-events");
    this.dc = dc;
    dc.onmessage = (e) => {
      try {
        const parsed = JSON.parse(e.data) as Record<string, unknown>;
        opts.onEvent(parsed);
      } catch {
        // Ignore malformed event payloads
      }
    };

    pc.onconnectionstatechange = () => {
      opts.onConnectionState?.(pc.connectionState);
    };

    pc.ontrack = (e) => {
      if (e.track.kind === "video") {
        const stream = e.streams[0] ?? new MediaStream([e.track]);
        opts.onAvatarStream(stream);
      }
    };

    // Sign-Speak SDP requirement: audio section MUST come before video section.
    const audioTracks = media.getAudioTracks();
    if (audioTracks.length > 0) {
      audioTracks.forEach((t) => pc.addTrack(t, media));
    } else {
      pc.addTransceiver("audio", { direction: "recvonly" });
    }
    media.getVideoTracks().forEach((t) => pc.addTrack(t, media));

    pc.onicecandidate = ({ candidate }) => {
      this.pendingCandidates.push(candidate);
      if (this.callUrl) {
        void this.trickle();
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const res = await fetch("https://api.sign-speak.com/v1/realtime/calls", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.clientSecret}`,
        "Content-Type": "application/sdp",
      },
      body: pc.localDescription?.sdp ?? offer.sdp,
    });

    if (res.status !== 201) {
      const errText = await res.text();
      await this.disconnect();
      throw new Error(`WebRTC handshake failed (${res.status}): ${errText.slice(0, 240)}`);
    }

    const loc = res.headers.get("Location");
    if (loc) {
      this.callUrl = new URL(loc, "https://api.sign-speak.com").toString();
    }
    const answerSdp = await res.text();
    await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
    await this.trickle();

    return { secretId: secretResp.id };
  }

  private async trickle(): Promise<void> {
    if (!this.callUrl || !this.clientSecret || !this.pc || this.pendingCandidates.length === 0) {
      return;
    }
    const batch = this.pendingCandidates.splice(0);
    const fragment = buildIceTrickleFragment(batch, (mid) => {
      const t = this.pc?.getTransceivers().find((tr) => tr.mid === mid);
      return t?.receiver.track.kind ?? "audio";
    });
    if (!fragment) return;
    try {
      await fetch(this.callUrl, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${this.clientSecret}`,
          "Content-Type": "application/trickle-ice-sdpfrag",
        },
        body: fragment,
      });
    } catch {
      // Trickle ICE errors are non-fatal if primary candidates already connected
    }
  }

  private sendEvent(payload: Record<string, unknown>): boolean {
    if (!this.dc || this.dc.readyState !== "open") return false;
    this.dc.send(JSON.stringify({ event_id: crypto.randomUUID(), ...payload }));
    return true;
  }

  startSigning(): boolean {
    return this.sendEvent({ type: "slr.start", preroll_frames: 6 });
  }

  stopSigning(): boolean {
    return this.sendEvent({ type: "slr.stop" });
  }

  renderAvatar(text: string): boolean {
    return this.sendEvent({ type: "slg.render", text: text.slice(0, 1000) });
  }

  cancelAvatar(): boolean {
    return this.sendEvent({ type: "slg.cancel" });
  }

  setAsrMuted(muted: boolean): boolean {
    return this.sendEvent({ type: muted ? "asr.mute" : "asr.unmute" });
  }

  async disconnect(): Promise<void> {
    const url = this.callUrl;
    const secret = this.clientSecret;
    this.callUrl = null;
    this.clientSecret = null;
    this.pendingCandidates = [];

    if (url && secret) {
      try {
        await fetch(url, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${secret}` },
        });
      } catch {
        // Ignore hangup network errors
      }
    }

    if (this.dc) {
      try { this.dc.close(); } catch {}
      this.dc = null;
    }
    if (this.pc) {
      try { this.pc.close(); } catch {}
      this.pc = null;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
  }
}
