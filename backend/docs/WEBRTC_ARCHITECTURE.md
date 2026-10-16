# Sokvia WebRTC architecture

```text
Browser A -- audio/video (SRTP via WebRTC, direct or TURN) -- Browser B
    |                                                        |
    +-- authenticated WebSocket -- FastAPI -- framed TCP ----+
                    SDP, ICE, and lifecycle only
```

The native TCP server owns the call state. An offer must name the other participant
of an existing direct conversation. After creation, the server ignores arbitrary
target claims and routes by the stored participants and selected browser sessions.
The first recipient session to answer wins; other signed-in sessions dismiss the call.

The browser obtains microphone/camera streams with `getUserMedia`, adds tracks to an
`RTCPeerConnection`, exchanges SDP and trickle ICE, buffers candidates until remote
descriptions exist, and monitors connection state. Audio/video frames are never sent
through Sokvia messages, MongoDB, FastAPI, WebSocket, or the native TCP protocol.

The default development configuration contains a public STUN server. Production NAT
reliability requires a managed or self-hosted TURN service configured through the
backend-only `WEBRTC_ICE_SERVERS` JSON value. Prefer time-limited TURN credentials.
Camera/microphone access requires HTTPS outside localhost.

Every terminal path stops local/remote tracks, closes the peer connection, clears ICE
queues and timers, and releases server call state. This includes decline, cancel, end,
timeout, selected-session disconnect, peer failure, signaling loss, logout, refresh,
and component teardown.
