export const LIVE_THRESHOLDS = {
    TIMESTAMP_WINDOW_THRESHOLD: 0.30,
    TIMESTAMP_TOLERANCE_THRESHOLD: 0.13,
    TIMESTAMP_CUTOFF_THRESHOLD: 0.35,

    DELAY_JUMP_GRACE_SEC: 0.08,
    DELAY_JUMP_PENALTY_PER_SEC: 0.35,

    HIP_HEIGHT_GRACE_THRESHOLD: 0.05,
    HIP_HEIGHT_TOLERANCE_THRESHOLD: 0.18,

    ANGLE_DECAY_POWER: 3.2,
    DEFAULT_ANGLE_SIGMA_DEG: 35.0,
    DEFAULT_ANGLE_CUTOFF_DEG: 58.0,
    BODY_ROTATION_SIGMA_DEG: 36.0,
    BODY_ROTATION_CUTOFF_DEG: 60.0,

    SLOW_VELOCITY_THRESHOLD: 30.0,
    FAST_VELOCITY_THRESHOLD: 120.0,
    VELOCITY_STATIC_GRACE_ABS: 25.0,
    VELOCITY_STATIC_TOLERANCE_ABS: 75.0,
    VELOCITY_BLEND_START: 15.0,
    VELOCITY_BLEND_END: 40.0,
    VELOCITY_MAX_RATIO: 2.4,

    STATIC_ANGLE_WEIGHT: 0.90,
    SLOW_ANGLE_WEIGHT: 0.78,
    FAST_ANGLE_WEIGHT: 0.68,

    INACTIVE_JOINT_BASE_WEIGHT: 0.12,
    USER_ACTIVITY_SALIENCE_WEIGHT: 0.85,

    ARITHMETIC_MEAN_BLEND: 0.35,
    POWER_MEAN_BLEND: 0.65,
    COHERENCE_BONUS_MAX: 0.08,

    FRAME_STILLNESS_MIN_REF_ACTIVITY: 0.25,
    FRAME_STILLNESS_FULL_RATIO: 0.45,
    FRAME_STILLNESS_FLOOR: 0.15,

    GLOBAL_POSITION_ACTIVE_WEIGHT: 0.12,
    GLOBAL_POSITION_IDLE_WEIGHT: 0.03,
    GLOBAL_HIP_HEIGHT_ACTIVE_THRESHOLD: 0.04,
    GLOBAL_ROTATION_ACTIVE_THRESHOLD_DEG: 20.0,

    LIVE_GATE_WINDOW_SEC: 4.0,
    MACRO_STEP_MIN_SEC: 0.25,
    MIN_REFERENCE_TRAVEL_PER_JOINT_DEG: 30.0,
    USER_TRAVEL_JITTER_DEADBAND_DEG: 4.0,
    ENERGY_GATE_FULL_RATIO: 0.45,
    ENERGY_GATE_FLOOR: 0.10,
    ENERGY_GATE_EXPONENT: 1.7,

    MIN_COHERENCE_MACRO_SAMPLES: 6,
    COHERENCE_GATE_FULL_COSINE: 0.40,
    COHERENCE_GATE_FLOOR: 0.25,
    COHERENCE_GATE_EXPONENT: 1.5,
};

const IGNORED_JOINTS = new Set(['r_torso', 'l_torso', 'r_ankle', 'l_ankle']);

const JOINT_ANGLE_PARAMS = {
    r_shoulder: [35.0, 58.0],
    l_shoulder: [35.0, 58.0],
    r_shoulder_horiz: [35.0, 58.0],
    l_shoulder_horiz: [35.0, 58.0],
    r_elbow: [35.0, 58.0],
    l_elbow: [35.0, 58.0],
    r_hip: [28.0, 50.0],
    l_hip: [28.0, 50.0],
    r_hip_horiz: [28.0, 50.0],
    l_hip_horiz: [28.0, 50.0],
    r_knee: [28.0, 50.0],
    l_knee: [28.0, 50.0],
};

const NEUTRAL_STANDING_ANGLES = {
    r_shoulder: 15.0,
    l_shoulder: 15.0,
    r_shoulder_horiz: 95.0,
    l_shoulder_horiz: 95.0,
    r_elbow: 170.0,
    l_elbow: 170.0,
    r_hip: 175.0,
    l_hip: 175.0,
    r_hip_horiz: 95.0,
    l_hip_horiz: 95.0,
    r_knee: 175.0,
    l_knee: 175.0,
};

function angularDifferenceDeg(angleA, angleB) {
    const diff = ((angleA - angleB + 180.0) % 360.0 + 360.0) % 360.0 - 180.0;
    return Math.abs(diff);
}

function getFixedSimilarity(diff, grace, tolerance) {
    const difference = Math.abs(diff);
    if (difference <= grace) return 1.0;
    if (difference >= tolerance || tolerance <= grace) return 0.0;
    return (tolerance - difference) / (tolerance - grace);
}

function getAngleSimilarity(diff, sigma, cutoff) {
    const difference = Math.abs(diff);
    if (difference >= cutoff || sigma <= 0.0) return 0.0;
    return Math.exp(-((difference / sigma) ** LIVE_THRESHOLDS.ANGLE_DECAY_POWER));
}

function getJointAngleSimilarity(jointName, angleDiff) {
    const [sigma, cutoff] = JOINT_ANGLE_PARAMS[jointName] ?? [
        LIVE_THRESHOLDS.DEFAULT_ANGLE_SIGMA_DEG,
        LIVE_THRESHOLDS.DEFAULT_ANGLE_CUTOFF_DEG,
    ];
    return getAngleSimilarity(angleDiff, sigma, cutoff);
}

function getVelocitySimilarity(baseVel, compareVel) {
    const absBase = Math.abs(baseVel);
    const staticSim = getFixedSimilarity(
        baseVel - compareVel,
        LIVE_THRESHOLDS.VELOCITY_STATIC_GRACE_ABS,
        LIVE_THRESHOLDS.VELOCITY_STATIC_TOLERANCE_ABS
    );

    if (absBase <= LIVE_THRESHOLDS.VELOCITY_BLEND_START) {
        return staticSim;
    }

    const signedRatio = compareVel / baseVel;
    let movingSim;
    if (signedRatio <= 0.0) {
        movingSim = 0.0;
    } else if (signedRatio < 0.6) {
        movingSim = signedRatio / 0.6;
    } else if (signedRatio <= 1.5) {
        movingSim = 1.0;
    } else if (signedRatio < LIVE_THRESHOLDS.VELOCITY_MAX_RATIO) {
        movingSim = (LIVE_THRESHOLDS.VELOCITY_MAX_RATIO - signedRatio) /
            (LIVE_THRESHOLDS.VELOCITY_MAX_RATIO - 1.5);
    } else {
        movingSim = 0.0;
    }

    if (Math.abs(baseVel - compareVel) <= LIVE_THRESHOLDS.VELOCITY_STATIC_GRACE_ABS) {
        movingSim = Math.max(movingSim, 0.85);
    }

    if (absBase >= LIVE_THRESHOLDS.VELOCITY_BLEND_END) {
        return movingSim;
    }

    const blend = (absBase - LIVE_THRESHOLDS.VELOCITY_BLEND_START) /
        (LIVE_THRESHOLDS.VELOCITY_BLEND_END - LIVE_THRESHOLDS.VELOCITY_BLEND_START);
    return (1.0 - blend) * staticSim + blend * movingSim;
}

function getAngleVelocityWeights(baseJoint) {
    const speed = Math.abs(baseJoint.velocity_deg_per_sec ?? 0);
    let angleWeight;
    if (speed < LIVE_THRESHOLDS.SLOW_VELOCITY_THRESHOLD) {
        angleWeight = LIVE_THRESHOLDS.STATIC_ANGLE_WEIGHT;
    } else if (speed < LIVE_THRESHOLDS.FAST_VELOCITY_THRESHOLD) {
        angleWeight = LIVE_THRESHOLDS.SLOW_ANGLE_WEIGHT;
    } else {
        angleWeight = LIVE_THRESHOLDS.FAST_ANGLE_WEIGHT;
    }
    return [angleWeight, 1.0 - angleWeight];
}

function getJointActivity(name, angle, velocity) {
    const neutralAngle = NEUTRAL_STANDING_ANGLES[name];
    let poseActivity;
    if (angle == null) {
        poseActivity = 0.0;
    } else if (neutralAngle == null) {
        poseActivity = 0.5;
    } else {
        const poseDeviation = Math.abs(angle - neutralAngle);
        poseActivity = Math.min(1.0, Math.max(0.0, poseDeviation - 10.0) / 45.0);
    }

    const motionActivity = Math.min(
        1.0,
        Math.max(0.0, Math.abs(velocity ?? 0) - 15.0) / 80.0
    );
    return Math.max(poseActivity, motionActivity);
}

export function getTimestampWeight(alignedDelay) {
    const difference = Math.abs(alignedDelay);
    if (difference <= LIVE_THRESHOLDS.TIMESTAMP_TOLERANCE_THRESHOLD) return 1.0;
    if (difference >= LIVE_THRESHOLDS.TIMESTAMP_CUTOFF_THRESHOLD) return 0.0;

    const remainingRange = LIVE_THRESHOLDS.TIMESTAMP_CUTOFF_THRESHOLD - LIVE_THRESHOLDS.TIMESTAMP_TOLERANCE_THRESHOLD;
    return (LIVE_THRESHOLDS.TIMESTAMP_CUTOFF_THRESHOLD - difference) / remainingRange;
}

function selectMacroPairs(pairs) {
    if (!pairs.length) return [];

    const macro = [pairs[0]];
    let lastTime = pairs[0].baseFrame.timestamp_sec;

    for (let i = 1; i < pairs.length; i++) {
        const currTime = pairs[i].baseFrame.timestamp_sec;
        if (currTime - lastTime >= LIVE_THRESHOLDS.MACRO_STEP_MIN_SEC) {
            macro.push(pairs[i]);
            lastTime = currTime;
        }
    }

    const lastPair = pairs[pairs.length - 1];
    if (
        macro[macro.length - 1] !== lastPair &&
        lastPair.baseFrame.timestamp_sec - macro[macro.length - 1].baseFrame.timestamp_sec >= 0.10
    ) {
        macro.push(lastPair);
    }

    return macro;
}

export function computeLiveActivityGate(matchedPairs) {
    const validPairs = matchedPairs.filter(p => p?.baseFrame);
    if (validPairs.length < 2) {
        return 1.0;
    }

    const latestTime = validPairs[validPairs.length - 1].baseFrame.timestamp_sec;
    const windowCutoff = latestTime - LIVE_THRESHOLDS.LIVE_GATE_WINDOW_SEC;
    const recentPairs = validPairs.filter(p => p.baseFrame.timestamp_sec >= windowCutoff);
    const macroPairs = selectMacroPairs(recentPairs);

    if (macroPairs.length < 2) {
        return 1.0;
    }

    let refTravel = 0.0;
    let userTravel = 0.0;
    const trackedJoints = new Set();

    for (let i = 1; i < macroPairs.length; i++) {
        const prevBase = macroPairs[i - 1].baseFrame;
        const currBase = macroPairs[i].baseFrame;
        const prevUser = macroPairs[i - 1].userFrame;
        const currUser = macroPairs[i].userFrame;

        for (const [name, currBaseJoint] of Object.entries(currBase.joints || {})) {
            if (IGNORED_JOINTS.has(name) || currBaseJoint.visibility === 0) continue;
            const prevBaseJoint = prevBase.joints?.[name];
            if (!prevBaseJoint || prevBaseJoint.visibility === 0) continue;

            trackedJoints.add(name);
            refTravel += Math.abs(currBaseJoint.angle - prevBaseJoint.angle);

            if (!prevUser || !currUser) continue;
            const prevUserJoint = prevUser.joints?.[name];
            const currUserJoint = currUser.joints?.[name];
            if (
                !prevUserJoint ||
                !currUserJoint ||
                prevUserJoint.visibility === 0 ||
                currUserJoint.visibility === 0 ||
                prevUserJoint.angle == null ||
                currUserJoint.angle == null
            ) {
                continue;
            }

            const stepTravel = Math.abs(currUserJoint.angle - prevUserJoint.angle);
            userTravel += Math.max(0.0, stepTravel - LIVE_THRESHOLDS.USER_TRAVEL_JITTER_DEADBAND_DEG);
        }
    }

    if (trackedJoints.size === 0 || refTravel <= 0.0) {
        return 1.0;
    }

    const meanRefTravelPerJoint = refTravel / trackedJoints.size;
    if (meanRefTravelPerJoint < LIVE_THRESHOLDS.MIN_REFERENCE_TRAVEL_PER_JOINT_DEG) {
        return 1.0;
    }

    const energyRatio = userTravel / refTravel;
    const normalizedEnergy = Math.min(
        1.0,
        Math.max(0.0, energyRatio / LIVE_THRESHOLDS.ENERGY_GATE_FULL_RATIO)
    );
    const energyGate = LIVE_THRESHOLDS.ENERGY_GATE_FLOOR +
        (1.0 - LIVE_THRESHOLDS.ENERGY_GATE_FLOOR) *
        (normalizedEnergy ** LIVE_THRESHOLDS.ENERGY_GATE_EXPONENT);

    if (macroPairs.length < LIVE_THRESHOLDS.MIN_COHERENCE_MACRO_SAMPLES) {
        return energyGate;
    }

    // Pooled mean-centered pose waveform cosine similarity across tracked joints
    let dotSum = 0.0;
    let refSqSum = 0.0;
    let userSqSum = 0.0;

    for (const name of trackedJoints) {
        const refSamples = [];
        const userSamples = [];

        for (const pair of macroPairs) {
            const baseJoint = pair.baseFrame.joints?.[name];
            if (!baseJoint || baseJoint.visibility === 0) continue;

            refSamples.push(baseJoint.angle);
            const userJoint = pair.userFrame?.joints?.[name];
            if (userJoint && userJoint.visibility > 0 && userJoint.angle != null) {
                userSamples.push(userJoint.angle);
            } else {
                userSamples.push(null);
            }
        }

        if (refSamples.length < 2) continue;

        const refMean = refSamples.reduce((a, b) => a + b, 0) / refSamples.length;
        const validUser = userSamples.filter(u => u != null);
        const userMean = validUser.length > 0
            ? validUser.reduce((a, b) => a + b, 0) / validUser.length
            : 0.0;

        for (let idx = 0; idx < refSamples.length; idx++) {
            const rDev = refSamples[idx] - refMean;
            refSqSum += rDev * rDev;
            const uVal = userSamples[idx];
            if (uVal != null) {
                const uDev = uVal - userMean;
                dotSum += rDev * uDev;
                userSqSum += uDev * uDev;
            }
        }
    }

    if (refSqSum <= 0.0) {
        return energyGate;
    }

    const cosine = userSqSum > 0.0
        ? dotSum / Math.sqrt(refSqSum * userSqSum)
        : 0.0;
    const normalizedCoherence = Math.min(
        1.0,
        Math.max(0.0, cosine / LIVE_THRESHOLDS.COHERENCE_GATE_FULL_COSINE)
    );
    const coherenceGate = LIVE_THRESHOLDS.COHERENCE_GATE_FLOOR +
        (1.0 - LIVE_THRESHOLDS.COHERENCE_GATE_FLOOR) *
        (normalizedCoherence ** LIVE_THRESHOLDS.COHERENCE_GATE_EXPONENT);

    return Math.min(energyGate, coherenceGate);
}

export function compareLiveFrames(baseFrame, liveFrame) {
    const losses = { angle: 0, velocity: 0, acceleration: 0, hipHeight: 0, hipRotation: 0 };

    const globalPos = baseFrame.global_position;
    const globalScores = [];
    let globalPositionActive = false;

    if (globalPos) {
        if (globalPos.hip_y != null && liveFrame.hip_height != null) {
            if (globalPos.hip_y > LIVE_THRESHOLDS.GLOBAL_HIP_HEIGHT_ACTIVE_THRESHOLD) {
                globalPositionActive = true;
            }
            const sim = getFixedSimilarity(
                globalPos.hip_y - liveFrame.hip_height,
                LIVE_THRESHOLDS.HIP_HEIGHT_GRACE_THRESHOLD,
                LIVE_THRESHOLDS.HIP_HEIGHT_TOLERANCE_THRESHOLD
            );
            globalScores.push(sim);
            losses.hipHeight += (1.0 - sim);
        }
        if (globalPos.body_rotation_deg != null && liveFrame.hip_rotation != null) {
            if (Math.abs(globalPos.body_rotation_deg) > LIVE_THRESHOLDS.GLOBAL_ROTATION_ACTIVE_THRESHOLD_DEG) {
                globalPositionActive = true;
            }
            const sim = getAngleSimilarity(
                angularDifferenceDeg(globalPos.body_rotation_deg, liveFrame.hip_rotation),
                LIVE_THRESHOLDS.BODY_ROTATION_SIGMA_DEG,
                LIVE_THRESHOLDS.BODY_ROTATION_CUTOFF_DEG
            );
            globalScores.push(sim);
            losses.hipRotation += (1.0 - sim);
        }
    }

    const globalScore = globalScores.length > 0
        ? globalScores.reduce((a, b) => a + b, 0) / globalScores.length
        : 0.0;

    const baseJointEntries = Object.entries(baseFrame.joints || {});
    const filteredEntries = baseJointEntries.filter(([name]) => !IGNORED_JOINTS.has(name));
    const candidateEntries = filteredEntries.length > 0 ? filteredEntries : baseJointEntries;

    let totalWeight = 0.0;
    let weightedSum = 0.0;
    let weightedSqrtSum = 0.0;
    const allJointScores = [];
    const activeJointScores = [];

    let refEngagementSum = 0.0;
    let userEngagementSum = 0.0;
    let engagementWeightSum = 0.0;

    for (const [name, baseJoint] of candidateEntries) {
        if (baseJoint.visibility === 0) continue;

        const compareJoint = liveFrame.joints?.[name];
        const [angleWeight, velocityWeight] = getAngleVelocityWeights(baseJoint);

        let score = 0.0;
        let userActivity = 0.0;
        if (!compareJoint || compareJoint.visibility === 0) {
            losses.angle += angleWeight * baseJoint.visibility;
            losses.velocity += velocityWeight * baseJoint.visibility;
        } else {
            let componentWeight = 0.0;

            if (compareJoint.angle != null) {
                const sim = getJointAngleSimilarity(
                    name,
                    baseJoint.angle - compareJoint.angle
                );
                score += sim * angleWeight;
                componentWeight += angleWeight;
                losses.angle += (1.0 - sim) * angleWeight * baseJoint.visibility;
            }
            if (compareJoint.angular_velocity != null) {
                const sim = getVelocitySimilarity(
                    baseJoint.velocity_deg_per_sec ?? 0,
                    compareJoint.angular_velocity
                );
                score += sim * velocityWeight;
                componentWeight += velocityWeight;
                losses.velocity += (1.0 - sim) * velocityWeight * baseJoint.visibility;
            }

            if (componentWeight > 0.0) {
                score /= componentWeight;
            }

            userActivity = getJointActivity(
                name,
                compareJoint.angle,
                compareJoint.angular_velocity
            );
        }

        const refActivity = getJointActivity(
            name,
            baseJoint.angle,
            baseJoint.velocity_deg_per_sec
        );
        const combinedActivity = Math.max(
            refActivity,
            LIVE_THRESHOLDS.USER_ACTIVITY_SALIENCE_WEIGHT * userActivity
        );
        const salience = LIVE_THRESHOLDS.INACTIVE_JOINT_BASE_WEIGHT +
            (1.0 - LIVE_THRESHOLDS.INACTIVE_JOINT_BASE_WEIGHT) * combinedActivity;
        const weight = salience * baseJoint.visibility;

        weightedSum += score * weight;
        weightedSqrtSum += Math.sqrt(Math.max(0.0, score)) * weight;
        totalWeight += weight;

        allJointScores.push(score);
        if (refActivity >= 0.35) {
            activeJointScores.push(score);
        }

        if (refActivity >= LIVE_THRESHOLDS.FRAME_STILLNESS_MIN_REF_ACTIVITY) {
            const engWeight = refActivity * baseJoint.visibility;
            refEngagementSum += refActivity * engWeight;
            userEngagementSum += userActivity * engWeight;
            engagementWeightSum += engWeight;
        }
    }

    let jointsScore = 0.0;
    if (totalWeight > 0.0) {
        const arithmeticMean = weightedSum / totalWeight;
        const powerMean = (weightedSqrtSum / totalWeight) ** 2;
        const coupledScore = LIVE_THRESHOLDS.ARITHMETIC_MEAN_BLEND * arithmeticMean +
            LIVE_THRESHOLDS.POWER_MEAN_BLEND * powerMean;

        const referenceScores = activeJointScores.length > 0 ? activeJointScores : allJointScores;
        const minRefScore = referenceScores.length > 0 ? Math.min(...referenceScores) : 0.0;
        const coherenceFactor = Math.min(1.0, Math.max(0.0, (minRefScore - 0.5) / 0.3));
        const scoreFactor = Math.min(1.0, Math.max(0.0, (coupledScore - 0.65) / 0.25));
        jointsScore = Math.min(
            1.0,
            coupledScore + LIVE_THRESHOLDS.COHERENCE_BONUS_MAX * coherenceFactor * scoreFactor
        );
    }

    let finalScore = jointsScore;
    if (globalScores.length > 0) {
        const globalWeight = globalPositionActive
            ? LIVE_THRESHOLDS.GLOBAL_POSITION_ACTIVE_WEIGHT
            : LIVE_THRESHOLDS.GLOBAL_POSITION_IDLE_WEIGHT;
        finalScore = globalScore * globalWeight + jointsScore * (1.0 - globalWeight);

        losses.hipHeight *= globalWeight;
        losses.hipRotation *= globalWeight;
    }

    if (engagementWeightSum > 0.0) {
        const refEngagement = refEngagementSum / engagementWeightSum;
        const userEngagement = userEngagementSum / engagementWeightSum;
        if (refEngagement >= LIVE_THRESHOLDS.FRAME_STILLNESS_MIN_REF_ACTIVITY) {
            const engagementRatio = userEngagement / refEngagement;
            if (engagementRatio < LIVE_THRESHOLDS.FRAME_STILLNESS_FULL_RATIO) {
                const normalized = Math.max(0.0, engagementRatio / LIVE_THRESHOLDS.FRAME_STILLNESS_FULL_RATIO);
                const stillnessFactor = LIVE_THRESHOLDS.FRAME_STILLNESS_FLOOR +
                    (1.0 - LIVE_THRESHOLDS.FRAME_STILLNESS_FLOOR) * (normalized ** 1.5);
                finalScore *= stillnessFactor;
            }
        }
    }

    return {
        score: finalScore,
        breakdown: losses,
    };
}
