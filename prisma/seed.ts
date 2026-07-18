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
    imageUrl: "/scenarios/construction-scaffold.webp",
    imagePrompt:
      "Illustrated exterior scaffold painting work with a missing guardrail, an unconnected harness, and a paint can near the platform edge; no text or injury.",
    visualStyle: "illustration",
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
    imageUrl: "/scenarios/manufacturing-press.webp",
    imagePrompt:
      "Illustrated metal press loading task with a raised guard, foot switch, sharp sheet material, and operator working quickly; no text or injury.",
    visualStyle: "illustration",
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
    imageUrl: "/scenarios/logistics-forklift.webp",
    imagePrompt:
      "Illustrated warehouse forklift travel with an obstructing load, raised forks, a pedestrian ahead, and unclear route separation; no text or injury.",
    visualStyle: "illustration",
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
    imageUrl: "/scenarios/care-wheelchair-transfer.webp",
    imagePrompt:
      "Illustrated care worker preparing a bed-to-wheelchair transfer with unlocked brakes, lowered footrests, and a small floor-level change; dignified, no text or injury.",
    visualStyle: "illustration",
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
  {
    id: "manufacturing-conveyor-jam",
    industry: "Manufacturing",
    title: "Clearing a jammed factory conveyor",
    situation:
      "A packaging-line conveyor has jammed at a transfer roller. The guard is open, the machine remains energized, and an operator is reaching toward the trapped carton while another worker stands near the start control.",
    background:
      "Production is behind schedule, and the normal isolation and jam-clearing tools have not yet been used.",
    location: "Factory packaging line",
    people: "Line operator and second production worker",
    tools: "Powered conveyor, transfer rollers, interlocked guard, clearing tool",
    notes: "Local lockout/tagout and machine-isolation procedures take precedence.",
    imageUrl: "/scenarios/manufacturing-conveyor-jam.webp",
    imagePrompt:
      "Illustrated factory packaging conveyor with a trapped carton, open guard, operator reaching toward transfer rollers, second worker near the controls, and cartons narrowing the aisle; no text or injury.",
    visualStyle: "illustration",
    modelAnswers: {
      hazards: [
        "The conveyor remains energized, and the operator reaches into the transfer point to remove the carton, resulting in a caught-between or crush incident.",
        "The guard is open, and the operator's loose sleeve moves close to the rotating roller, resulting in entanglement.",
        "The start control remains available, and the second worker restarts the conveyor while the operator's hands are inside, resulting in a crush incident.",
        "Cartons obstruct the aisle, and the second worker steps around them while watching the jam, resulting in a trip and fall.",
      ],
      keyHazard:
        "The conveyor remains energized, and the operator reaches into the transfer point to remove the carton, resulting in a caught-between or crush incident.",
      controls: [
        "Stop, isolate, lock out, and verify zero energy before anyone enters the conveyor danger zone.",
        "Keep effective interlocked guards closed and functional during operation.",
        "Use the designated clearing tool and trained jam-clearing procedure after isolation.",
      ],
      goal: "When the conveyor jams, we will stop, isolate, lock out, verify zero energy, and use the designated clearing tool.",
      callout: "Conveyor isolated — zero energy — CHECK!",
    },
  },
  {
    id: "laboratory-acid-dilution",
    industry: "Laboratory",
    title: "Diluting concentrated acid in a chemistry experiment",
    situation:
      "A laboratory technician is preparing a dilute acid solution in a fume hood. Water is being poured into concentrated acid, the technician's face is close to the vessel, and reagent bottles crowd the work surface.",
    background:
      "The experiment is being prepared quickly before a scheduled class, and the face shield remains on the bench.",
    location: "Chemistry laboratory fume hood",
    people: "Laboratory technician",
    tools:
      "Concentrated acid, water, glassware, secondary containment tray, fume hood, splash goggles, face shield",
    notes:
      "Verify the chemical-specific procedure, safety data sheet, compatibility rules, and required protective equipment before work.",
    imageUrl: "/scenarios/laboratory-acid-dilution.webp",
    imagePrompt:
      "Illustrated chemistry laboratory acid-dilution setup in a fume hood, water being added to concentrated acid, face shield on the bench, crowded reagent bottles, and glassware near the edge; no text or injury.",
    visualStyle: "illustration",
    modelAnswers: {
      hazards: [
        "Concentrated acid is in the receiving vessel, and the technician pours water into it, causing rapid heating and a splash that results in a chemical burn.",
        "The technician's face is close to the vessel without the face shield in place, and a splash reaches the eyes or face, resulting in a chemical burn.",
        "Incompatible reagents share the crowded work surface, and the technician knocks one container into another, causing a hazardous reaction and chemical exposure.",
        "Glassware is positioned near the bench edge, and the technician catches it with a sleeve, causing it to fall and result in a cut or chemical spill.",
      ],
      keyHazard:
        "Concentrated acid is in the receiving vessel, and the technician pours water into it, causing rapid heating and a splash that results in a chemical burn.",
      controls: [
        "Use the approved procedure: start with water and add acid slowly while stirring and controlling temperature.",
        "Perform the dilution in suitable secondary containment behind the correctly positioned fume-hood sash.",
        "Wear the chemical-specific eye, face, hand, and body protection required by the procedure and safety data sheet.",
      ],
      goal: "When diluting concentrated acid, we will start with water, add acid slowly under controlled conditions, and verify the hood and protective equipment before pouring.",
      callout: "Acid to water — slowly — CHECK!",
    },
  },
  {
    id: "hospitality-hot-oil-filtering",
    industry: "Hospitality",
    title: "Filtering cooking oil in a commercial kitchen",
    situation:
      "A kitchen worker is preparing to drain hot cooking oil from a fryer into an open container. The floor is wet, another worker is crossing the route, and the receiving container is close to the edge of a low trolley.",
    background: "The oil-filtering task is being completed before the next service period.",
    location: "Commercial kitchen fryer station",
    people: "Kitchen worker and coworker",
    tools: "Deep fryer, drain valve, heat-rated oil container, trolley, cleaning equipment",
    notes: "Follow the fryer manufacturer's cooling, draining, and filtration procedure.",
    imageUrl: "/scenarios/hospitality-hot-oil-filtering.webp",
    imagePrompt:
      "Illustrated commercial kitchen fryer station with a hot-oil draining setup, open receiving container on a low trolley, wet floor, and coworker crossing the route; no text or injury.",
    visualStyle: "illustration",
    modelAnswers: {
      hazards: [
        "The floor is wet, and the worker moves an open container of hot oil across it, resulting in a slip and thermal burn.",
        "The receiving container is unstable near the trolley edge, and the worker opens the fryer drain, causing hot oil to spill and result in a burn.",
        "The transfer route is shared, and the coworker collides with the worker carrying oil, causing a spill and thermal burn.",
        "The oil remains above the safe handling temperature, and the worker touches the drain assembly without suitable protection, resulting in a burn.",
      ],
      keyHazard:
        "The floor is wet, and the worker moves an open container of hot oil across it, resulting in a slip and thermal burn.",
      controls: [
        "Allow the oil to reach the manufacturer's safe handling temperature and use the approved closed filtering or transfer system.",
        "Clean and dry the floor, isolate the transfer route, and keep other workers clear.",
        "Use a stable heat-rated container and trolley together with the required heat-resistant protective equipment.",
      ],
      goal: "When filtering cooking oil, we will verify a safe temperature, dry and isolate the route, and use the approved closed transfer equipment.",
      callout: "Oil route dry and clear — CHECK!",
    },
  },
];

for (const scenario of scenarios) {
  await prisma.scenario.upsert({ where: { id: scenario.id }, update: scenario, create: scenario });
}

await prisma.$disconnect();
