import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const scenarios = [
  {
    id: "construction-scaffold",
    industry: "Construction",
    title: "Exterior work from a scaffold",
    situation:
      "A worker is painting an exterior wall from a tube-and-coupler scaffold. Part of the guardrail is missing, and a paint can has been placed near the edge of the platform.",
    background:
      "The platform is approximately five metres high. The worker's harness lanyard is not connected.",
    location: "Exterior tube-and-coupler scaffold",
    people: "Painter and workers below",
    tools: "Scaffold, full-body harness, lifeline, paint can",
    notes: "Review the actual scaffold inspection and fall-protection requirements before work.",
    imagePrompt:
      "Realistic exterior scaffold painting work with a missing guardrail, an unconnected harness, and a paint can near the platform edge; no text or injury.",
    modelAnswers: {
      hazards: [
        "The guardrail is missing, and the worker leans beyond the platform edge, resulting in a fall from height.",
        "The worker moves without connecting the full-body harness to the lifeline, loses footing, and falls from the scaffold.",
        "The paint can is placed at the platform edge, and the worker kicks it, causing it to fall and strike a person below.",
        "There is a gap in the scaffold boards, and the worker steps into it, resulting in a trip and fall.",
      ],
      keyHazard:
        "The guardrail is missing, and the worker leans beyond the platform edge, resulting in a fall from height.",
      controls: [
        "Restore and inspect the guardrail before work begins.",
        "Keep the full-body harness connected to an approved lifeline while moving and working.",
        "Place materials in a stable area away from platform edges.",
      ],
      goal: "When working near the scaffold edge, we will connect our full-body harness to the lifeline and keep our body inside the guardrails.",
      callout: "Harness connected — CHECK!",
    },
  },
  {
    id: "manufacturing-press",
    industry: "Manufacturing",
    title: "Loading material into a press",
    situation:
      "An operator is manually placing material into a metal press. The guard is raised, and a foot switch is being used instead of a two-hand control.",
    background: "Production is busy, and the operator is rushing.",
    location: "Metal press workstation",
    people: "Press operator",
    tools: "Metal press, raised guard, foot switch, sheet material",
    notes: "Hands can enter the die area while the start control remains available.",
    imagePrompt:
      "Realistic metal press loading task with a raised guard, foot switch, sharp sheet material, and operator working quickly; no text or injury.",
    modelAnswers: {
      hazards: [
        "The operator's hand remains inside the die area, and the foot switch is activated, resulting in a crushing injury.",
        "The guard is raised, and the operator reaches toward moving press parts, resulting in entanglement.",
        "Sharp material edges are exposed, and the operator handles the sheet with an unprotected grip, resulting in a cut.",
      ],
      keyHazard:
        "The operator's hand remains inside the die area, and the foot switch is activated, resulting in a crushing injury.",
      controls: [
        "Use the two-hand control and prohibit foot-switch operation for this task.",
        "Keep the guard and presence-sensing protective device active.",
        "Use a dedicated feeding tool so hands never enter the die area.",
      ],
      goal: "When loading material, we will remove both hands from the die area and use the two-hand control to start the press.",
      callout: "Hands clear — CHECK!",
    },
  },
  {
    id: "logistics-forklift",
    industry: "Logistics",
    title: "Forklift operation in a warehouse",
    situation:
      "A forklift is carrying a pallet through a warehouse. A pedestrian is ahead, the forks are raised during travel, and the load blocks the operator's forward view.",
    background: "Pedestrian and vehicle routes are not clearly separated.",
    location: "Outbound warehouse aisle",
    people: "Forklift operator and pedestrian picker",
    tools: "Counterbalance forklift and loaded pallet",
    notes: "Pedestrian and vehicle routes are not clearly separated.",
    imageUrl: "/worksite-realistic.webp",
    imagePrompt:
      "Realistic warehouse forklift travel with an obstructing load, raised forks, a pedestrian ahead, and unclear route separation; no text or injury.",
    modelAnswers: {
      hazards: [
        "The load blocks the operator's forward view, and the forklift travels forward without a spotter, striking a pedestrian.",
        "The forks are raised during travel, and the operator turns sharply, causing the forklift to overturn.",
        "Pedestrian and vehicle routes are not separated, and a picker steps into the aisle without checking, resulting in a collision.",
      ],
      keyHazard:
        "The load blocks the operator's forward view, and the forklift travels forward without a spotter, striking a pedestrian.",
      controls: [
        "Travel in reverse when forward visibility is blocked, or use a trained spotter.",
        "Lower the forks to the site's specified safe travel height.",
        "Separate pedestrian and forklift routes with barriers or controlled crossings.",
      ],
      goal: "When the load blocks forward visibility, we will travel in reverse or use a spotter and proceed at walking speed.",
      callout: "Travel route clear — CHECK!",
    },
  },
  {
    id: "care-wheelchair-transfer",
    industry: "Care work",
    title: "Transfer from bed to wheelchair",
    situation:
      "A care worker is helping a person transfer from a bed to a wheelchair. The wheelchair brakes are not locked, the footrests are down, and there is a small change in floor level.",
    background: "The worker is attempting the transfer alone.",
    location: "Resident room",
    people: "Care worker and person receiving assistance",
    tools: "Bed, wheelchair, transfer aid",
    notes: "The assessment and care plan determine the required aid and assistance.",
    imagePrompt:
      "Realistic care worker preparing a bed-to-wheelchair transfer with unlocked brakes, lowered footrests, and a small floor-level change; dignified, no text or injury.",
    modelAnswers: {
      hazards: [
        "The wheelchair brakes are not locked, and the transfer begins, allowing the chair to move and the person to fall.",
        "The worker bends at the waist and lifts the person alone, resulting in a back strain.",
        "The footrests remain down, and the person's legs contact them during transfer, resulting in a trip or cut.",
      ],
      keyHazard:
        "The wheelchair brakes are not locked, and the transfer begins, allowing the chair to move and the person to fall.",
      controls: [
        "Lock both wheelchair brakes and clear the footrests before transfer.",
        "Use an appropriate transfer aid.",
        "Use two-person assistance when the assessment or care plan requires it.",
      ],
      goal: "When transferring a person, we will lock both brakes, clear the footrests, and use the required transfer aid and assistance.",
      callout: "Brakes both locked — CHECK!",
    },
  },
];

for (const scenario of scenarios) {
  await prisma.scenario.upsert({ where: { id: scenario.id }, update: scenario, create: scenario });
}

await prisma.$disconnect();
