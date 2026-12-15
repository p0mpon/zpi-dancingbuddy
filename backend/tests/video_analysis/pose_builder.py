"""
Hand-made MediaPipe poses for the video analysis tests (not a test module itself).

MediaPipe gives 33 landmarks per frame, each [x, y, z, visibility]:
- world landmarks: metres around the hips, y pointing down; used for the joint angles;
- image landmarks ("vis"): 0..1 of the picture, y pointing down; used for the hip height.

pose() builds one standing person whose elbow angles, hip height and body rotation can be set,
so a test knows the exact angle the analysis should measure.
"""
import math

LANDMARK_COUNT = 33

# MediaPipe landmark indexes used below
NOSE = 0
L_SHOULDER, R_SHOULDER = 11, 12
L_ELBOW, R_ELBOW = 13, 14
L_WRIST, R_WRIST = 15, 16
L_HIP, R_HIP = 23, 24
L_KNEE, R_KNEE = 25, 26
L_ANKLE, R_ANKLE = 27, 28
L_FOOT, R_FOOT = 31, 32

UPPER_ARM = 0.3
FOREARM = 0.3


def _forearm_end(elbow, elbow_deg, side):
    """
    Wrist position for a given elbow angle. The upper arm hangs straight down, so 180° is a
    straight arm and 90° is the forearm pointing sideways.
    """
    bend = math.radians(180.0 - elbow_deg)
    return [elbow[0] + side * FOREARM * math.sin(bend), elbow[1] + FOREARM * math.cos(bend), elbow[2]]


def pose(
    *,
    l_elbow_deg=180.0,
    r_elbow_deg=180.0,
    image_hip_y=0.5,
    rotation_deg=0.0,
    visibility=1.0,
    l_wrist_visibility=None,
):
    """
    Returns (world_landmarks, vis_landmarks): two 33 x 4 lists for one frame.

    image_hip_y  where the hips are in the picture (nose at 0.1, ankles at 0.9);
                 a larger value means lower hips, e.g. a squat;
    rotation_deg turns the hips around the vertical axis (0 = facing the camera).
    """
    world = [[0.01 * i, 0.01 * i, 0.0, visibility] for i in range(LANDMARK_COUNT)]

    def put(index, x, y, z=0.0):
        world[index] = [x, y, z, visibility]

    put(NOSE, 0.0, -0.6)
    put(L_SHOULDER, 0.2, -0.4)
    put(R_SHOULDER, -0.2, -0.4)
    put(L_ELBOW, 0.2, -0.4 + UPPER_ARM)
    put(R_ELBOW, -0.2, -0.4 + UPPER_ARM)
    put(L_WRIST, *_forearm_end(world[L_ELBOW], l_elbow_deg, side=1))
    put(R_WRIST, *_forearm_end(world[R_ELBOW], r_elbow_deg, side=-1))
    rotation = math.radians(rotation_deg)
    put(L_HIP, 0.1 * math.cos(rotation), 0.1, 0.1 * math.sin(rotation))
    put(R_HIP, -0.1 * math.cos(rotation), 0.1, -0.1 * math.sin(rotation))
    put(L_KNEE, 0.1, 0.5)
    put(R_KNEE, -0.1, 0.5)
    put(L_ANKLE, 0.1, 0.9)
    put(R_ANKLE, -0.1, 0.9)
    put(L_FOOT, 0.15, 0.95, 0.1)
    put(R_FOOT, -0.15, 0.95, 0.1)
    if l_wrist_visibility is not None:
        world[L_WRIST][3] = l_wrist_visibility

    vis = [[0.5, 0.5, 0.0, visibility] for _ in range(LANDMARK_COUNT)]
    vis[NOSE] = [0.5, 0.1, 0.0, visibility]
    vis[L_HIP] = [0.55, image_hip_y, 0.0, visibility]
    vis[R_HIP] = [0.45, image_hip_y, 0.0, visibility]
    vis[L_ANKLE] = [0.55, 0.9, 0.0, visibility]
    vis[R_ANKLE] = [0.45, 0.9, 0.0, visibility]
    return world, vis


def raw_frame(timestamp, **pose_kwargs):
    """One frame in the shape the browser sends for a dance attempt (RawFrame as a dict)."""
    world, vis = pose(**pose_kwargs)
    return {'timestamp': timestamp, 'world_landmarks': world, 'vis_landmarks': vis}
