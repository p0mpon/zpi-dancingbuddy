export const LIVE_THRESHOLDS = {
    TIMESTAMP_WINDOW_THRESHOLD: 0.40,
    TIMESTAMP_TOLERANCE_THRESHOLD: 0.15,
    TIMESTAMP_CUTOFF_THRESHOLD: 0.45,

    HIP_HEIGHT_GRACE_THRESHOLD: 0.05,
    HIP_HEIGHT_TOLERANCE_THRESHOLD: 0.18,

    ANGLE_GRACE_THRESHOLD: 18.0,
    ANGLE_TOLERANCE_THRESHOLD: 60.0,

    SLOW_VELOCITY_THRESHOLD: 30.0,
    FAST_VELOCITY_THRESHOLD: 120.0,
    VELOCITY_STATIC_GRACE_ABS: 25.0,
    VELOCITY_STATIC_TOLERANCE_ABS: 85.0,
    VELOCITY_BLEND_START: 15.0,
    VELOCITY_BLEND_END: 40.0,

    STATIC_ANGLE_WEIGHT: 0.90,
    SLOW_ANGLE_WEIGHT: 0.82,
    FAST_ANGLE_WEIGHT: 0.75,

    INACTIVE_JOINT_BASE_WEIGHT: 0.20,

    ARITHMETIC_MEAN_BLEND: 0.35,
    POWER_MEAN_BLEND: 0.65,
    COHERENCE_BONUS_MAX: 0.08,

    GLOBAL_POSITION_ACTIVE_WEIGHT: 0.12,
    GLOBAL_POSITION_IDLE_WEIGHT: 0.03,
    GLOBAL_HIP_HEIGHT_ACTIVE_THRESHOLD: 0.04,
    GLOBAL_ROTATION_ACTIVE_THRESHOLD_DEG: 20.0,

    MIN_REFERENCE_TRAVEL_PER_JOINT_DEG: 30.0,
    ENERGY_GATE_FULL_RATIO: 0.40,
    ENERGY_GATE_FLOOR: 0.15,
};

const IGNORED_JOINTS = new Set(['r_torso', 'l_torso']);

const NEUTRAL_STANDING_ANGLES = {
    r_shoulder: 15.0,
    l_shoulder: 15.0,
    r_elbow: 170.0,
    l_elbow: 170.0,
    r_hip: 175.0,
    l_hip: 175.0,
    r_knee: 175.0,
    l_knee: 175.0,
    r_ankle: 100.0,
    l_ankle: 100.0,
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
    } else if (signedRatio < 3.0) {
        movingSim = (3.0 - signedRatio) / 1.5;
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

function getJointActivity(name, baseJoint) {
    const neutralAngle = NEUTRAL_STANDING_ANGLES[name];
    let poseActivity;
    if (neutralAngle == null) {
        poseActivity = 0.5;
    } else {
        const poseDeviation = Math.abs(baseJoint.angle - neutralAngle);
        poseActivity = Math.min(1.0, Math.max(0.0, poseDeviation - 10.0) / 45.0);
    }

    const motionActivity = Math.min(
        1.0,
        Math.max(0.0, Math.abs(baseJoint.velocity_deg_per_sec ?? 0) - 15.0) / 80.0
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

export function computeLiveActivityGate(matchedPairs) {
    let refTravel = 0.0;
    let userTravel = 0.0;
    const trackedJoints = new Set();

    for (let i = 1; i < matchedPairs.length; i++) {
        const prevBase = matchedPairs[i - 1]?.baseFrame;
        const currBase = matchedPairs[i]?.baseFrame;
        const prevUser = matchedPairs[i - 1]?.userFrame;
        const currUser = matchedPairs[i]?.userFrame;
        if (!prevBase || !currBase || !prevUser || !currUser) continue;

        for (const [name, currBaseJoint] of Object.entries(currBase.joints || {})) {
            if (IGNORED_JOINTS.has(name)) continue;
            const prevBaseJoint = prevBase.joints?.[name];
            if (!prevBaseJoint) continue;

            const prevUserJoint = prevUser.joints?.[name];
            const currUserJoint = currUser.joints?.[name];
            if (
                !prevUserJoint ||
                !currUserJoint ||
                prevUserJoint.angle == null ||
                currUserJoint.angle == null
            ) {
                continue;
            }

            trackedJoints.add(name);
            refTravel += Math.abs(currBaseJoint.angle - prevBaseJoint.angle);
            userTravel += Math.abs(currUserJoint.angle - prevUserJoint.angle);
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
    const normalized = Math.min(1.0, Math.max(0.0, energyRatio / LIVE_THRESHOLDS.ENERGY_GATE_FULL_RATIO));
    return LIVE_THRESHOLDS.ENERGY_GATE_FLOOR + (1.0 - LIVE_THRESHOLDS.ENERGY_GATE_FLOOR) * (normalized ** 1.5);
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
            const sim = getFixedSimilarity(
                angularDifferenceDeg(globalPos.body_rotation_deg, liveFrame.hip_rotation),
                LIVE_THRESHOLDS.ANGLE_GRACE_THRESHOLD,
                LIVE_THRESHOLDS.ANGLE_TOLERANCE_THRESHOLD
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

    for (const [name, baseJoint] of candidateEntries) {
        if (baseJoint.visibility === 0) continue;

        const compareJoint = liveFrame.joints?.[name];
        const [angleWeight, velocityWeight] = getAngleVelocityWeights(baseJoint);

        let score = 0.0;
        if (!compareJoint || compareJoint.visibility === 0) {
            losses.angle += angleWeight * baseJoint.visibility;
            losses.velocity += velocityWeight * baseJoint.visibility;
        } else {
            let componentWeight = 0.0;

            if (compareJoint.angle != null) {
                const sim = getFixedSimilarity(
                    baseJoint.angle - compareJoint.angle,
                    LIVE_THRESHOLDS.ANGLE_GRACE_THRESHOLD,
                    LIVE_THRESHOLDS.ANGLE_TOLERANCE_THRESHOLD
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
        }

        const activity = getJointActivity(name, baseJoint);
        const salience = LIVE_THRESHOLDS.INACTIVE_JOINT_BASE_WEIGHT +
            (1.0 - LIVE_THRESHOLDS.INACTIVE_JOINT_BASE_WEIGHT) * activity;
        const weight = salience * baseJoint.visibility;

        weightedSum += score * weight;
        weightedSqrtSum += Math.sqrt(Math.max(0.0, score)) * weight;
        totalWeight += weight;

        allJointScores.push(score);
        if (activity >= 0.35) {
            activeJointScores.push(score);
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

    return {
        score: finalScore,
        breakdown: losses,
    };
}
