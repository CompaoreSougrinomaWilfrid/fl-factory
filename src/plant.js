/* The building: 72 m x 40 m, twelve motors, a gateway in the control room and a Wi-Fi access point.
   A cotton gin: seed cotton comes in at the left, lint goes back towards the press at the far left. Positions in metres. */
var Plant = {
  width: 72, height: 40,
  gateway: [65.5, 11.2], wifi: [29, 19.5], room: [61.5, 1.5, 9, 8.5],
  /* name, machine [x, y, width, height], position of the motor and its sensor */
  motors: [
    { name: "Suction fan", box: [3, 27, 7.5, 7], at: [11.3, 32.5] },
    { name: "Dryer fan", box: [12.5, 28.5, 6.5, 6.5], at: [15.5, 27.6] },
    { name: "Seed cotton cleaner", box: [25.5, 25, 9.5, 6.5], at: [30.5, 24.1] },
    { name: "Stick machine", box: [25.5, 33, 9.5, 5.5], at: [35.9, 36] },
    { name: "Distributor", box: [38, 30.5, 26.5, 3.5], at: [37.1, 32.2] },
    { name: "Gin stand 1", box: [38, 20, 7.5, 7.5], at: [41.5, 19.1] },
    { name: "Gin stand 2", box: [47.5, 20, 7.5, 7.5], at: [51, 19.1] },
    { name: "Gin stand 3", box: [57, 20, 7.5, 7.5], at: [60.5, 19.1] },
    { name: "Lint cleaner 1", box: [38, 9, 8.5, 6.5], at: [43, 16.4] },
    { name: "Lint cleaner 2", box: [49.5, 9, 8.5, 6.5], at: [58.9, 13] },
    { name: "Condenser", box: [23.5, 8, 9.5, 6.5], at: [33.9, 12] },
    { name: "Bale press", box: [6, 6, 10.5, 9], at: [17.4, 11] }
  ],
  /* the drying tower: steel, no motor of its own */
  others: [[20.2, 26.5, 3.5, 8.5]]
};
