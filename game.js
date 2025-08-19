(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  // Responsive canvas sizing
  function resizeCanvas() {
    const aspectRatio = 480 / 680;
    const maxWidth = window.innerWidth * 0.9;
    const maxHeight = (window.innerHeight - 30) * 0.9;
    let newWidth = maxWidth;
    let newHeight = newWidth / aspectRatio;

    if (newHeight > maxHeight) {
      newHeight = maxHeight;
      newWidth = newHeight * aspectRatio;
    }

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(newWidth * dpr);
    canvas.height = Math.round(newHeight * dpr);
    canvas.style.width = `${newWidth}px`;
    canvas.style.height = `${newHeight}px`;
    ctx.scale(dpr, dpr);
  }

  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();

  const configDiv = document.getElementById("config");
  const bindElems = [
    document.getElementById("bindLeft"),
    document.getElementById("bindDown"),
    document.getElementById("bindUp"),
    document.getElementById("bindRight"),
  ];
  const startBtn = document.getElementById("startBtn");
  const resetBtn = document.getElementById("resetDefault");
  const clearBtn = document.getElementById("clearBinds");

  const defaultBinds = ["ArrowLeft", "ArrowDown", "ArrowUp", "ArrowRight"];
  let keyBinds = [...defaultBinds];

  try {
    const saved = JSON.parse(localStorage.getItem("fnfBinds") || "null");
    if (saved && Array.isArray(saved) && saved.length === 4) keyBinds = saved;
  } catch {}

  function labelForKey(k) {
    if (k === "ArrowLeft") return "←";
    if (k === "ArrowDown") return "↓";
    if (k === "ArrowUp") return "↑";
    if (k === "ArrowRight") return "→";
    if (k === " ") return "␣";
    return k.length === 1 ? k.toUpperCase() : k;
  }
  function refreshBindLabels() {
    bindElems.forEach((el, i) => {
      el.textContent = labelForKey(keyBinds[i]);
    });
  }
  refreshBindLabels();

  let waitingBind = null;
  bindElems.forEach((el, i) => {
    el.addEventListener("click", () => {
      waitingBind = i;
      bindElems[i].classList.add("waiting");
      bindElems[i].textContent = "Pressione...";
    });
  });

  const bindCaptureListener = (e) => {
    if (waitingBind === null) return;
    e.preventDefault();
    const k = e.key;
    keyBinds[waitingBind] = k;
    bindElems[waitingBind].classList.remove("waiting");
    waitingBind = null;
    refreshBindLabels();
  };
  window.addEventListener("keydown", bindCaptureListener, { capture: true });

  resetBtn.addEventListener("click", () => {
    keyBinds = [...defaultBinds];
    refreshBindLabels();
  });
  clearBtn.addEventListener("click", () => {
    localStorage.removeItem("fnfBinds");
    keyBinds = [...defaultBinds];
    refreshBindLabels();
  });

  startBtn.addEventListener("click", () => {
    try {
      localStorage.setItem("fnfBinds", JSON.stringify(keyBinds));
    } catch {}
    window.removeEventListener("keydown", bindCaptureListener, {
      capture: true,
    });
    configDiv.style.display = "none";
    canvas.style.display = "block";
    canvas.focus();
    startGame(keyBinds);
  });

  function startGame(keyBinds) {
    const normalize = (s) => (s || "").toLowerCase();
    const keyBindsNorm = keyBinds.map((k) => normalize(k));
    const getLaneFromKey = (key) => keyBindsNorm.indexOf(normalize(key));

    const W = canvas.width;
    const H = canvas.height;
    const lanes = 4;
    const laneWidth = W / lanes;
    const hitY = H - 100;
    const arrowSize = 30;

    const BPM = 120;
    const beatMs = 60000 / BPM;
    const speed = 0.35;

    const sickWindow = 45;
    const goodWindow = 90;
    const badWindow = 135;
    const missWindow = 180;

    const minHoldBeats = 2;
    const maxHoldBeats = 3;

    let score = 0,
      combo = 0,
      bestCombo = 0,
      health = 70;
    let sickCount = 0,
      goodCount = 0,
      badCount = 0,
      missCount = 0;
    const healthGainSick = 2,
      healthGainGood = 1,
      healthGainBad = 0.2,
      healthLossMiss = 12;
    const holdTickGain = 0.1;

    let notes = [];
    let songTime = 0,
      lastFrame = performance.now();
    let running = true;
    let feedbacks = [];
    let receptorPulse = [0, 0, 0, 0];
    let nextBeatTime = beatMs * 4;
    let difficulty = 1;

    const keysDown = new Array(lanes).fill(false);
    const touchLanes = new Array(lanes).fill(null); // Track touch IDs per lane

    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    function laneCenterX(l) {
      return l * laneWidth + laneWidth / 2;
    }
    function noteYFromTime(hitTime) {
      const dt = hitTime - songTime;
      return hitY - dt * speed;
    }
    function pushFeedback(text, x, y, color = "#e6edf3") {
      feedbacks.push({ text, x, y, t: 0, color });
    }

    function resetGame() {
      score = 0;
      combo = 0;
      bestCombo = 0;
      health = 70;
      sickCount = 0;
      goodCount = 0;
      badCount = 0;
      missCount = 0;
      songTime = 0;
      lastFrame = performance.now();
      running = true;
      feedbacks = [];
      notes = [];
      nextBeatTime = beatMs * 4;
      difficulty = 1;
      keysDown.fill(false);
      touchLanes.fill(null);
      for (let i = 0; i < 16; i++) generateBeat();
      resizeCanvas();
    }

    function drawBackground() {
      for (let l = 0; l < lanes; l++) {
        const x = l * laneWidth;
        ctx.fillStyle = l % 2 ? "#111a2d" : "#0f1726";
        ctx.fillRect(x, 0, laneWidth, H);
      }
      ctx.fillStyle = "#2f3b5b";
      ctx.fillRect(0, hitY - 4, W, 8);
      for (let l = 0; l < lanes; l++) {
        drawReceptor(l, keysDown[l], receptorPulse[l]);
      }
    }

    function drawReceptor(lane, active, pulse) {
      const x = laneCenterX(lane);
      const y = hitY;
      if (active || pulse > 0) {
        const radius = 38 + Math.min(pulse, 150) / 6;
        ctx.save();
        ctx.globalAlpha = active ? 0.45 : 0.25;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = ["#a000a055", "#1bb2f355", "#0ac80a55", "#ff000055"][
          lane
        ];
        ctx.fill();
        ctx.restore();
      }
      drawArrow(x, y, lane, true, active);
    }

    function drawArrow(x, y, dir, receptor = false, active = false) {
      ctx.save();
      ctx.translate(x, y);
      const colors = ["#a000a0", "#1bb2f3", "#0ac80a", "#ff0000"];
      const base = receptor ? (active ? "#e6edf3" : "#9fb2d9") : colors[dir];
      ctx.fillStyle = base;
      ctx.strokeStyle = "#0b0f17";
      ctx.lineWidth = 2;
      const s = receptor ? arrowSize * 0.9 : arrowSize;
      ctx.beginPath();
      if (dir === 0) {
        ctx.moveTo(-s, 0);
        ctx.lineTo(s * 0.6, -s * 0.8);
        ctx.lineTo(s * 0.6, s * 0.8);
      } else if (dir === 1) {
        ctx.moveTo(0, s);
        ctx.lineTo(-s * 0.8, -s * 0.6);
        ctx.lineTo(s * 0.8, -s * 0.6);
      } else if (dir === 2) {
        ctx.moveTo(0, -s);
        ctx.lineTo(-s * 0.8, s * 0.6);
        ctx.lineTo(s * 0.8, s * 0.6);
      } else {
        ctx.moveTo(s, 0);
        ctx.lineTo(-s * 0.6, -s * 0.8);
        ctx.lineTo(-s * 0.6, s * 0.8);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    function drawHoldBody(x, y1, y2, active, lane) {
      const w = laneWidth * 0.3;
      const cx = x - w / 2;
      const yTop = Math.min(y1, y2);
      const yBot = Math.max(y1, y2);
      const colors = ["#a000a0", "#1bb2f3", "#0ac80a", "#ff0000"];
      ctx.fillStyle = active ? colors[lane] + "99" : colors[lane] + "55";
      ctx.fillRect(cx, yTop, w, Math.max(6, yBot - yTop));
      if (active) {
        ctx.strokeStyle = "#ffffffcc";
        ctx.lineWidth = 2;
        ctx.strokeRect(cx, yTop, w, yBot - yTop);
        ctx.save();
        ctx.shadowColor = colors[lane];
        ctx.shadowBlur = 10;
        ctx.fillStyle = colors[lane] + "66";
        ctx.fillRect(cx, yTop, w, yBot - yTop);
        ctx.restore();
      }
    }

    function drawHUD() {
      ctx.fillStyle = "#e6edf3";
      ctx.font = "16px system-ui, sans-serif";
      ctx.fillText(`Score: ${score}`, 10, 24);
      ctx.fillText(`Combo: ${combo}`, 10, 46);
      ctx.fillText(`Max: ${bestCombo}`, 10, 68);
      ctx.fillText(`Sick: ${sickCount}`, 10, 90);
      ctx.fillText(`Good: ${goodCount}`, 10, 112);
      ctx.fillText(`Bad: ${badCount}`, 10, 134);
      ctx.fillText(`Miss: ${missCount}`, 10, 156);
      const barW = 180,
        barH = 16,
        bx = W - barW - 12,
        by = 14;
      ctx.fillStyle = "#1f2a44";
      ctx.fillRect(bx, by, barW, barH);
      const hW = Math.round(barW * clamp(health / 100, 0, 1));
      ctx.fillStyle =
        health > 50 ? "#0ac80a" : health > 25 ? "#facc15" : "#ff0000";
      ctx.fillRect(bx, by, hW, barH);
      ctx.strokeStyle = "#101520";
      ctx.strokeRect(bx, by, barW, barH);
      ctx.font = "bold 22px system-ui, sans-serif";
      ctx.textAlign = "center";
      feedbacks.forEach((f) => {
        const alpha = clamp(1 - f.t / 800, 0, 1);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y - f.t * 0.04);
      });
      ctx.globalAlpha = 1;
      ctx.textAlign = "left";
    }

    function drawNotes() {
      for (const n of notes) {
        const x = laneCenterX(n.lane);
        const yHead = noteYFromTime(n.time);
        if (n.type === "hold") {
          const yTail = noteYFromTime(n.time + n.duration);
          drawHoldBody(
            x,
            yHead,
            yTail,
            keysDown[n.lane] && n.started && !n.judgedTail && !n.releasedEarly,
            n.lane
          );
          drawArrow(x, yHead, n.lane);
          drawArrow(x, yTail, n.lane);
        } else {
          drawArrow(x, yHead, n.lane);
        }
      }
    }

    function canPlaceNote(lane, time, duration = 0) {
      const endTime = time + duration;
      for (const n of notes) {
        if (n.lane !== lane) continue;
        const nEnd = n.type === "hold" ? n.time + n.duration : n.time;
        if (
          Math.abs(n.time - time) < beatMs * 1.5 ||
          (time >= n.time && time <= nEnd) ||
          (endTime >= n.time && endTime <= nEnd)
        ) {
          return false;
        }
      }
      return true;
    }

    function generateBeat() {
      const density = clamp(0.5 + difficulty * 0.06, 0.5, 0.9);
      const beatTime = nextBeatTime;
      const availableLanes = [0, 1, 2, 3].filter((lane) =>
        canPlaceNote(lane, beatTime)
      );
      if (availableLanes.length > 0 && Math.random() < density) {
        const notesThisBeat = Math.random() < 0.15 ? 2 : 1;
        const selectedLanes = [];
        for (let i = 0; i < notesThisBeat && availableLanes.length > 0; i++) {
          const lane = availableLanes.splice(
            Math.floor(Math.random() * availableLanes.length),
            1
          )[0];
          selectedLanes.push(lane);
          if (Math.random() < 0.25) {
            const beats =
              Math.floor(Math.random() * (maxHoldBeats - minHoldBeats + 1)) +
              minHoldBeats;
            const duration = beats * beatMs;
            if (canPlaceNote(lane, beatTime, duration)) {
              notes.push({
                lane,
                time: beatTime,
                type: "hold",
                duration,
                started: false,
                releasedEarly: false,
                judgedHead: false,
                judgedTail: false,
                startAccuracy: null,
              });
            }
          } else {
            notes.push({
              lane,
              time: beatTime,
              type: "tap",
              judgedHead: false,
            });
          }
        }
      }
      if (Math.random() < 0.3) {
        const offBeatTime = beatTime + beatMs / 2;
        const availableOffBeatLanes = [0, 1, 2, 3].filter((lane) =>
          canPlaceNote(lane, offBeatTime)
        );
        if (availableOffBeatLanes.length > 0) {
          const lane =
            availableOffBeatLanes[
              Math.floor(Math.random() * availableOffBeatLanes.length)
            ];
          if (Math.random() < 0.2) {
            const duration = 2 * beatMs;
            if (canPlaceNote(lane, offBeatTime, duration)) {
              notes.push({
                lane,
                time: offBeatTime,
                type: "hold",
                duration,
                started: false,
                releasedEarly: false,
                judgedHead: false,
                judgedTail: false,
                startAccuracy: null,
              });
            }
          } else {
            notes.push({
              lane,
              time: offBeatTime,
              type: "tap",
              judgedHead: false,
            });
          }
        }
      }
      nextBeatTime += beatMs;
    }

    function judgeOffset(offset) {
      const a = Math.abs(offset);
      if (a <= sickWindow) return "Sick";
      if (a <= goodWindow) return "Good";
      if (a <= badWindow) return "Bad";
      if (a <= missWindow) return "Miss";
      return null;
    }

    function getJudgementColor(j) {
      if (j === "Sick") return "#1bb2f3";
      if (j === "Good") return "#0ac80a";
      if (j === "Bad") return "#a000a0";
      if (j === "Miss") return "#ff0000";
      return "#e6edf3";
    }

    function applyJudgement(n, j, isTail = false) {
      const x = laneCenterX(n.lane);
      const y = isTail ? hitY + 20 : hitY - 20;
      const text = isTail ? "Hold OK" : j;
      pushFeedback(text, x, y, getJudgementColor(j));
      if (j === "Sick") {
        score += isTail ? 150 : 300 + Math.floor(combo * 0.1);
        combo++;
        bestCombo = Math.max(bestCombo, combo);
        health = clamp(health + (isTail ? 1 : healthGainSick), 0, 100);
        if (!isTail) sickCount++;
      } else if (j === "Good") {
        score += isTail ? 75 : 150 + Math.floor(combo * 0.05);
        combo++;
        bestCombo = Math.max(bestCombo, combo);
        health = clamp(health + (isTail ? 0.5 : healthGainGood), 0, 100);
        if (!isTail) goodCount++;
      } else if (j === "Bad") {
        score += isTail ? 25 : 50;
        combo = 0;
        health = clamp(health + (isTail ? 0.1 : healthGainBad), 0, 100);
        if (!isTail) badCount++;
      } else {
        combo = 0;
        health = clamp(health - healthLossMiss, 0, 100);
        if (!isTail) missCount++;
      }
    }

    // Keyboard input
    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      const lane = getLaneFromKey(e.key);
      if (lane === -1) return;
      e.preventDefault();
      keysDown[lane] = true;
      receptorPulse[lane] = 180;

      let candidate = null;
      let minAbs = Infinity;
      for (const n of notes) {
        if (n.lane !== lane) continue;
        if (n.type === "tap" && !n.judgedHead) {
          const off = songTime - n.time;
          const a = Math.abs(off);
          if (a < minAbs && a <= missWindow) {
            minAbs = a;
            candidate = { note: n, offset: off };
          }
        } else if (n.type === "hold" && !n.judgedHead) {
          const off = songTime - n.time;
          const a = Math.abs(off);
          if (a < minAbs && a <= missWindow) {
            minAbs = a;
            candidate = { note: n, offset: off };
          }
        }
      }
      if (candidate) {
        const j = judgeOffset(candidate.offset) || "Miss";
        candidate.note.judgedHead = true;
        if (candidate.note.type === "tap") {
          applyJudgement(candidate.note, j);
        } else {
          if (j !== "Miss") {
            candidate.note.started = true;
            candidate.note.startAccuracy = j;
          } else {
            candidate.note.releasedEarly = true;
          }
          applyJudgement(candidate.note, j);
        }
      }
    });

    window.addEventListener("keyup", (e) => {
      const lane = getLaneFromKey(e.key);
      if (lane === -1) return;
      e.preventDefault();
      keysDown[lane] = false;
      for (const n of notes) {
        if (
          n.lane !== lane ||
          n.type !== "hold" ||
          !n.started ||
          n.judgedTail ||
          n.releasedEarly
        )
          continue;
        const off = songTime - (n.time + n.duration);
        if (songTime < n.time + n.duration - goodWindow) {
          n.releasedEarly = true;
          applyJudgement(n, "Miss", true);
        }
      }
    });

    // Touch input
    canvas.addEventListener("touchstart", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      for (let touch of e.changedTouches) {
        const x = (touch.clientX - rect.left) * dpr;
        const lane = Math.floor(x / laneWidth);
        if (lane >= 0 && lane < lanes && touchLanes[lane] === null) {
          touchLanes[lane] = touch.identifier;
          keysDown[lane] = true;
          receptorPulse[lane] = 180;

          let candidate = null;
          let minAbs = Infinity;
          for (const n of notes) {
            if (n.lane !== lane) continue;
            if (n.type === "tap" && !n.judgedHead) {
              const off = songTime - n.time;
              const a = Math.abs(off);
              if (a < minAbs && a <= missWindow) {
                minAbs = a;
                candidate = { note: n, offset: off };
              }
            } else if (n.type === "hold" && !n.judgedHead) {
              const off = songTime - n.time;
              const a = Math.abs(off);
              if (a < minAbs && a <= missWindow) {
                minAbs = a;
                candidate = { note: n, offset: off };
              }
            }
          }
          if (candidate) {
            const j = judgeOffset(candidate.offset) || "Miss";
            candidate.note.judgedHead = true;
            if (candidate.note.type === "tap") {
              applyJudgement(candidate.note, j);
            } else {
              if (j !== "Miss") {
                candidate.note.started = true;
                candidate.note.startAccuracy = j;
              } else {
                candidate.note.releasedEarly = true;
              }
              applyJudgement(candidate.note, j);
            }
          }
        }
      }
    });

    canvas.addEventListener("touchend", (e) => {
      e.preventDefault();
      for (let touch of e.changedTouches) {
        const lane = touchLanes.indexOf(touch.identifier);
        if (lane !== -1) {
          touchLanes[lane] = null;
          keysDown[lane] = false;
          for (const n of notes) {
            if (
              n.lane !== lane ||
              n.type !== "hold" ||
              !n.started ||
              n.judgedTail ||
              n.releasedEarly
            )
              continue;
            const off = songTime - (n.time + n.duration);
            if (songTime < n.time + n.duration - goodWindow) {
              n.releasedEarly = true;
              applyJudgement(n, "Miss", true);
            }
          }
        }
      }
    });

    window.addEventListener("touchstart", (e) => {
      if (!running) {
        e.preventDefault();
        resetGame();
      }
    });

    window.addEventListener("keydown", (e) => {
      if (!running && e.key === "Enter") {
        e.preventDefault();
        resetGame();
      }
    });

    function update(dt) {
      if (!running) return;
      songTime += dt;
      while (nextBeatTime < songTime + 4000) {
        generateBeat();
        difficulty += 0.0025;
      }
      for (let i = 0; i < 4; i++) {
        receptorPulse[i] = Math.max(0, receptorPulse[i] - dt * 0.9);
      }
      for (const n of notes) {
        if (n.type === "tap") {
          if (!n.judgedHead && songTime - n.time > missWindow) {
            n.judgedHead = true;
            applyJudgement(n, "Miss");
          }
        } else {
          if (!n.judgedHead && songTime - n.time > missWindow) {
            n.judgedHead = true;
            n.releasedEarly = true;
            applyJudgement(n, "Miss");
          }
          if (n.started && !n.judgedTail && !n.releasedEarly) {
            if (keysDown[n.lane]) {
              health = clamp(health + holdTickGain * (dt / 16.67), 0, 100);
            }
            if (songTime >= n.time + n.duration) {
              n.judgedTail = true;
              applyJudgement(n, n.startAccuracy || "Good", true);
            }
          }
        }
      }
      notes = notes.filter((n) => {
        const tailTime = n.type === "hold" ? n.time + n.duration : n.time;
        return noteYFromTime(tailTime) < H + 60;
      });
      for (const f of feedbacks) f.t += dt;
      feedbacks = feedbacks.filter((f) => f.t < 800);
      if (health <= 0) running = false;
    }

    function render() {
      ctx.clearRect(0, 0, W, H);
      drawBackground();
      drawNotes();
      drawHUD();
      if (!running) {
        ctx.fillStyle = "rgba(0,0,0,.6)";
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#fff";
        ctx.font = "bold 42px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("GAME OVER", W / 2, H / 2 - 8);
        ctx.font = "16px system-ui, sans-serif";
        ctx.fillText(
          "Toque ou pressione Enter para reiniciar",
          W / 2,
          H / 2 + 26
        );
        ctx.textAlign = "start";
      }
    }

    function loop(t) {
      const now = t || performance.now();
      const dt = clamp(now - lastFrame, 0, 50);
      lastFrame = now;
      update(dt);
      render();
      requestAnimationFrame(loop);
    }

    resetGame();
    requestAnimationFrame(loop);
  }
})();
