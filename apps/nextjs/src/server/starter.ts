import type { Question, Topic } from "../lib/questions";

// Original practice material for local play without a configured bank.
// IDs are stable so bookmarks and reviews survive an app restart.
type Card = [
  prompt: string,
  answer: string,
  explanation: string,
  choices?: [string, string, string, string],
];
const pairs: [Topic, Card, Card][] = [
  [
    "biology",
    [
      "Which of the following organelles is the primary site of cellular respiration in a eukaryotic cell?",
      "X",
      "The electron transport chain sits in the inner mitochondrial membrane. It generates the proton gradient used to make ATP.",
      ["Nucleus", "Mitochondrion", "Ribosome", "Golgi apparatus"],
    ],
    [
      "Which enzyme uses a proton gradient to produce ATP from ADP and inorganic phosphate?",
      "ATP synthase",
      "Protons moving down their electrochemical gradient drive rotation in ATP synthase.",
    ],
  ],
  [
    "biology",
    [
      "Which nucleic acid carries amino acids to a ribosome during translation?",
      "Y",
      "Each transfer RNA pairs its anticodon with a codon on messenger RNA.",
      ["DNA", "mRNA", "tRNA", "rRNA"],
    ],
    [
      "How many different three-base codons can be made from four RNA bases?",
      "64",
      "Each of three positions has four possibilities, giving $4^3=64$.",
    ],
  ],
  [
    "biology",
    [
      "What type of cell division reduces a diploid cell to haploid products?",
      "Meiosis",
      "Meiosis separates homologous chromosomes, then sister chromatids.",
    ],
    [
      "During which stage do homologous chromosomes normally exchange segments?",
      "W",
      "Crossing over happens when homologous chromosomes pair in prophase I.",
      ["Prophase I", "Metaphase II", "Anaphase II", "Telophase I"],
    ],
  ],
  [
    "biology",
    [
      "Which plant tissue transports sugars from leaves to roots?",
      "Z",
      "Phloem moves sugars from sources to sinks. Xylem mainly conducts water and dissolved minerals.",
      ["Xylem", "Epidermis", "Cork", "Phloem"],
    ],
    [
      "What is the name of the pores in a leaf surface that are regulated by guard cells?",
      "Stomata (accept: stoma)",
      "Guard cells control the opening of stomata and regulate gas exchange and water loss.",
    ],
  ],
  [
    "chemistry",
    [
      "Which element has the electron configuration $1s^2 2s^2 2p^4$ in its neutral ground state?",
      "Y",
      "The exponents sum to eight electrons. A neutral oxygen atom has eight protons.",
      ["Carbon", "Nitrogen", "Oxygen", "Fluorine"],
    ],
    [
      "How many unpaired electrons are in the ground state of a neutral oxygen atom?",
      "2",
      "Hund’s rule puts one electron in each of three p orbitals before one of them pairs up.",
    ],
  ],
  [
    "chemistry",
    [
      "Which substance has the lowest pH in a 0.1 molar aqueous solution at room temperature?",
      "X",
      "Hydrochloric acid dissociates almost completely. Acetic acid is weak.",
      ["Acetic acid", "Hydrochloric acid", "Sodium chloride", "Ammonia"],
    ],
    [
      "At 25 °C a solution has pH 9. What is its pOH?",
      "5",
      "At this temperature pH and pOH sum to 14.",
    ],
  ],
  [
    "chemistry",
    [
      "What name is given to atoms of the same element that differ in neutron count?",
      "Isotopes (accept: isotope)",
      "Isotopes have equal atomic numbers and different mass numbers.",
    ],
    [
      "A neutral atom of chlorine-37 has 17 protons. How many neutrons does it contain?",
      "Z",
      "The neutron count is $37-17=20$.",
      ["17", "18", "19", "20"],
    ],
  ],
  [
    "chemistry",
    [
      "What happens to the oxidation number of an atom when it is oxidized?",
      "W",
      "Oxidation is formally the loss of electrons, so the oxidation number rises.",
      [
        "It increases",
        "It decreases",
        "It stays constant",
        "It always becomes zero",
      ],
    ],
    [
      "What is the oxidation number of sulfur in the sulfate ion, $SO_4^{2-}$?",
      "+6",
      "Four oxygens contribute −8. Sulfur must contribute +6 for a net charge of −2.",
    ],
  ],
  [
    "physics",
    [
      "Which quantity is conserved in an isolated inelastic collision?",
      "W",
      "Without a net external impulse, the total momentum stays the same even when kinetic energy changes.",
      [
        "Total momentum",
        "Kinetic energy",
        "Speed of each object",
        "Mechanical power",
      ],
    ],
    [
      "A 2 kg cart moving at 6 m/s sticks to a stationary 4 kg cart. What is their final speed in meters per second?",
      "2",
      "Divide the initial momentum of 12 kg·m/s by the combined mass of 6 kg.",
    ],
  ],
  [
    "physics",
    [
      "Which of these waves can travel through a vacuum?",
      "Z",
      "Radio waves are electromagnetic and can propagate without a material medium.",
      ["Sound", "A seismic P wave", "A water wave", "A radio wave"],
    ],
    [
      "A radio wave has frequency 100 MHz. Using $c=3\\times10^8$ m/s, find its wavelength in meters.",
      "3",
      "The wavelength is speed divided by frequency, or $3\\times10^8/10^8$ meters.",
    ],
  ],
  [
    "physics",
    [
      "What is the SI unit of electrical resistance?",
      "Ohm (accept: ohms or Ω)",
      "One ohm is one volt per ampere.",
    ],
    [
      "What is the equivalent resistance, in ohms, of 6 Ω and 3 Ω resistors in parallel?",
      "X",
      "Conductances add. $1/6+1/3=1/2$, so the resistance is 2 Ω.",
      ["1", "2", "4.5", "9"],
    ],
  ],
  [
    "physics",
    [
      "An object moves in a circle at constant speed. In which direction does its acceleration point?",
      "Y",
      "The velocity changes direction as a result of inward acceleration.",
      [
        "Along the velocity",
        "Away from the center",
        "Toward the center",
        "Opposite the velocity",
      ],
    ],
    [
      "If speed doubles and radius is fixed, by what factor does centripetal acceleration change?",
      "4",
      "Centripetal acceleration is $v^2/r$, so doubling speed multiplies it by four.",
    ],
  ],
  [
    "math",
    [
      "Which number is the derivative of $f(x)=x^3-2x$ evaluated at $x=2$?",
      "Y",
      "Substitute 2 into $f'(x)=3x^2-2$.",
      ["4", "6", "10", "12"],
    ],
    [
      "What is the integral of $3x^2-2$ from 0 to 2?",
      "4",
      "The antiderivative $x^3-2x$ evaluates to 4 at the upper bound and 0 at the lower bound.",
    ],
  ],
  [
    "math",
    [
      "Two fair six-sided dice are rolled. Which sum is most likely?",
      "X",
      "Six ordered pairs sum to 7. Every other sum has fewer possibilities.",
      ["6", "7", "8", "9"],
    ],
    [
      "What is the probability that two independent rolls of a fair six-sided die give the same number?",
      "1/6",
      "Six of the 36 ordered outcomes are doubles.",
    ],
  ],
  [
    "math",
    [
      "What is the sum of the roots of $x^2-7x+10=0$?",
      "7",
      "The polynomial factors as $(x-2)(x-5)$.",
    ],
    [
      "Which is the product of the roots of $2x^2+5x-12=0$?",
      "W",
      "By Vieta’s formulas, the product is $c/a=-12/2$.",
      ["−6", "−5", "5", "6"],
    ],
  ],
  [
    "math",
    [
      "A circle has circumference $10\\pi$. Which is its area?",
      "Z",
      "The radius is 5. The area is $\\pi r^2$.",
      ["$5\\pi$", "$10\\pi$", "$20\\pi$", "$25\\pi$"],
    ],
    [
      "What is the length of the hypotenuse of a right triangle whose legs measure 8 and 15?",
      "17",
      "The Pythagorean theorem gives $\\sqrt{8^2+15^2}=17$.",
    ],
  ],
  [
    "earth and space",
    [
      "Which boundary is associated with the formation of new oceanic crust?",
      "W",
      "Magma cools to form new crust at a spreading ridge.",
      [
        "Divergent",
        "Transform",
        "Continent-continent convergent",
        "Subduction zone",
      ],
    ],
    [
      "What is the most abundant volcanic rock in the oceanic crust?",
      "Basalt",
      "Basaltic lava forms the upper volcanic layer of oceanic crust.",
    ],
  ],
  [
    "earth and space",
    [
      "What causes the seasons on Earth?",
      "Z",
      "The tilt changes daylight hours and the angle of sunlight over the course of a year.",
      [
        "Earth’s daily rotation",
        "Solar flares",
        "The Moon’s orbit",
        "Earth’s axial tilt",
      ],
    ],
    [
      "During which month is the Northern Hemisphere tilted most directly toward the Sun?",
      "June",
      "At the June solstice the Sun reaches its northernmost declination.",
    ],
  ],
  [
    "earth and space",
    [
      "What is the name for the point on Earth’s surface directly above an earthquake’s focus?",
      "Epicenter (accept: epicentre)",
      "The focus is the subsurface origin. The epicenter is its projection onto the surface.",
    ],
    [
      "Which characteristic of the outer core explains why S waves cannot travel through it?",
      "X",
      "Shear waves require rigidity, which a liquid lacks.",
      ["High pressure", "Liquid state", "Large radius", "Magnetism"],
    ],
  ],
  [
    "earth and space",
    [
      "Which atmospheric layer contains most of Earth’s ozone?",
      "Y",
      "Ultraviolet light drives ozone production in the stratosphere.",
      ["Troposphere", "Mesosphere", "Stratosphere", "Thermosphere"],
    ],
    [
      "How many oxygen atoms make up a molecule of ozone?",
      "3",
      "The chemical formula of ozone is $O_3$.",
    ],
  ],
  [
    "energy",
    [
      "Which device converts light directly to electrical energy?",
      "Z",
      "A photovoltaic cell uses light to generate mobile charge carriers.",
      ["Turbine", "Fuel cell", "Thermocouple", "Photovoltaic cell"],
    ],
    [
      "A panel receives 800 watts of sunlight and delivers 160 watts of electric power. What is its efficiency as a percentage?",
      "20 (accept: 20%)",
      "Divide the output by the input and multiply by 100.",
    ],
  ],
  [
    "energy",
    [
      "Which nuclear process powers a main-sequence star?",
      "W",
      "Hydrogen nuclei fuse to produce helium and release energy.",
      ["Fusion", "Fission", "Beta decay", "Electron capture"],
    ],
    [
      "What particle sustains a chain reaction in a conventional uranium fission reactor?",
      "Neutron (accept: neutrons)",
      "A fission event releases neutrons that can initiate further fissions.",
    ],
  ],
  [
    "energy",
    [
      "What is the SI unit of power?",
      "Watt (accept: watts or W)",
      "A watt is one joule per second.",
    ],
    [
      "How much energy in kilowatt-hours does a 500-watt motor draw if it operates at that input for 3 hours?",
      "Y",
      "Multiply 0.5 kilowatts by 3 hours.",
      ["0.15", "0.5", "1.5", "15"],
    ],
  ],
  [
    "energy",
    [
      "A pumped-storage plant pumps water uphill. In which form is the energy primarily stored?",
      "X",
      "Raising water increases its gravitational potential energy.",
      ["Thermal", "Gravitational potential", "Chemical", "Nuclear"],
    ],
    [
      "A 10 kg mass rises 5 m. Using $g=10$ m/s², what is the increase in potential energy in joules?",
      "500",
      "The change in potential energy is $mgh=10\\times10\\times5$.",
    ],
  ],
  [
    "astronomy",
    [
      "Which planet has the shortest orbital period around the Sun?",
      "Y",
      "Mercury is the closest planet to the Sun and orbits it in about 88 Earth days.",
      ["Mars", "Venus", "Mercury", "Earth"],
    ],
    [
      "What is the name of the point in a planet’s orbit closest to the Sun?",
      "Perihelion",
      "At perihelion the distance to the Sun is smallest. Aphelion is the farthest point.",
    ],
  ],
  [
    "astronomy",
    [
      "Which stellar property can be estimated most directly from a star’s color?",
      "X",
      "The peak wavelength of a thermal spectrum depends on temperature.",
      ["Mass", "Surface temperature", "Distance", "Age"],
    ],
    [
      "If a blackbody’s absolute temperature doubles, by what factor does the power emitted per unit area increase?",
      "16",
      "The Stefan–Boltzmann law gives a dependence on the fourth power of temperature.",
    ],
  ],
  [
    "astronomy",
    [
      "What galaxy contains our solar system?",
      "Milky Way (accept: Milky Way Galaxy)",
      "Our solar system lies in the Orion Spur of the Milky Way.",
    ],
    [
      "Which galaxy is the closest large spiral galaxy to the Milky Way?",
      "W",
      "Andromeda, also called M31, is the other major spiral in the Local Group.",
      ["Andromeda", "Whirlpool", "Sombrero", "Pinwheel"],
    ],
  ],
  [
    "astronomy",
    [
      "Which object is a stellar remnant supported primarily by electron degeneracy pressure?",
      "Z",
      "Electron degeneracy pressure supports white dwarfs against collapse.",
      ["Brown dwarf", "Red giant", "Black hole", "White dwarf"],
    ],
    [
      "What compact object is observed as a pulsar when its rotating radiation beam sweeps across Earth?",
      "Neutron star",
      "A strongly magnetized rotating neutron star can generate regular pulses.",
    ],
  ],
  [
    "earth science",
    [
      "Which mineral defines hardness 10 on the Mohs scale?",
      "W",
      "Diamond is the hardest reference mineral in this scratch test.",
      ["Diamond", "Quartz", "Talc", "Calcite"],
    ],
    [
      "Which mineral defines hardness 1 on the Mohs scale?",
      "Talc",
      "Talc is the softest reference mineral on the scale.",
    ],
  ],
  [
    "earth science",
    [
      "Which rock forms when limestone undergoes metamorphism?",
      "Y",
      "Recrystallization of carbonate minerals in limestone produces marble.",
      ["Granite", "Slate", "Marble", "Sandstone"],
    ],
    [
      "Which calcium carbonate mineral is the principal component of most limestone?",
      "Calcite",
      "Calcite has the chemical formula $CaCO_3$.",
    ],
  ],
  [
    "earth science",
    [
      "What process converts water vapor directly into ice without a liquid phase?",
      "Deposition (accept: desublimation)",
      "Deposition is the direct transition from gas to solid.",
    ],
    [
      "Which phase change takes in heat?",
      "Z",
      "Sublimation requires energy to move molecules from a solid into the gas phase.",
      ["Condensation", "Freezing", "Deposition", "Sublimation"],
    ],
  ],
  [
    "earth science",
    [
      "Which instrument measures atmospheric pressure?",
      "X",
      "A barometer responds to the force exerted by the overlying air.",
      ["Anemometer", "Barometer", "Hygrometer", "Thermometer"],
    ],
    [
      "What is the name for a line joining points of equal pressure on a weather map?",
      "Isobar (accept: isobars)",
      "Weather maps use isobars to show pressure patterns.",
    ],
  ],
  [
    "general science",
    [
      "Which prefix denotes a factor of $10^{-6}$?",
      "Z",
      "Micro means one millionth, abbreviated µ.",
      ["Milli", "Nano", "Pico", "Micro"],
    ],
    [
      "How many nanometers are there in 0.025 millimeters?",
      "25000",
      "There are a million nanometers in a millimeter. Multiply 0.025 by a million.",
    ],
  ],
  [
    "general science",
    [
      "Which of these is a vector?",
      "X",
      "A velocity has both magnitude and direction.",
      ["Mass", "Velocity", "Time", "Temperature"],
    ],
    [
      "Two perpendicular forces of 3 and 4 newtons act on a point. What is the magnitude of the resultant in newtons?",
      "5",
      "Use $\\sqrt{3^2+4^2}$ for perpendicular components.",
    ],
  ],
  [
    "general science",
    [
      "What is the term for the mass of a substance per unit volume?",
      "Density (accept: mass density)",
      "Density is the ratio of mass to volume.",
    ],
    [
      "What is the density, in grams per cubic centimeter, of a 90-gram sample that occupies 30 cubic centimeters?",
      "Y",
      "Divide 90 grams by 30 cubic centimeters.",
      ["0.3", "1", "3", "30"],
    ],
  ],
  [
    "general science",
    [
      "Which statistic is least sensitive to a single extremely large outlier?",
      "W",
      "The median is determined by the middle position in the sorted data.",
      ["Median", "Mean", "Range", "Standard deviation"],
    ],
    [
      "What is the median of 2, 4, 6, 10, 11, and 15?",
      "8",
      "For six observations, average the third and fourth values, 6 and 10.",
    ],
  ],
];

export const starter: Question[] = pairs.flatMap(
  ([topic, tossup, bonus], index) =>
    [tossup, bonus].map(
      ([prompt, answer, explanation, choices], part): Question => ({
        id: `starter-${index + 1}-${part}`,
        number: index + 1,
        topic,
        bonus: part === 1,
        type: choices ? "multipleChoice" : "shortAnswer",
        prompt,
        answer,
        explanation,
        choices:
          choices?.map((text, i) => ({
            letter: "WXYZ".charAt(i),
            answer: text,
          })) ?? [],
        source: "",
        pronunciations: [],
      }),
    ),
);
