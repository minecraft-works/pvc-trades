Feature: Tile Loading
  As a user viewing the map
  I want tiles to be loaded straight from the map server
  So that I always see the best available map detail

  The mocked map server answers every tile with a colour-coded image:
  detail tiles (server zoom 8, 512 blocks) are bright, overview tiles
  (server zoom 4, 8192 blocks) are dark.

  Background:
    Given the tile loading test app is configured

  @tiles @loading
  Scenario: Both tile levels are requested for an overworld shop
    When I open the navigation map with an overworld item
    Then detail level tiles should be requested
    And overview level tiles should be requested

  @tiles @loading @nether @unified
  Scenario: A nether shop is shown on overworld tiles
    When I open the navigation map with a nether item
    Then overworld tile requests should be made
    And nether shop markers should be visible
    And no nether tile requests should be made

  @tiles @loading @request-counting
  Scenario: Loaded tiles are not requested again while the map stays put
    When I open the navigation map with an overworld item
    And all requested tiles have loaded
    Then no tile should be requested again during the next player updates

  @tiles @loading @far-away
  Scenario: Far-away shops request the tiles at their location
    When I open the navigation map with a far-away shop item
    Then tiles containing the block position (50000, 50000) should be requested at both levels

  @tiles @missing @fallback @error
  Scenario: Overview stays visible when the server has no detail tiles
    Given the map server has no detail tiles
    When I open the navigation map with an overworld item
    Then detail level tiles should be requested
    And no detail tile should remain on the map
    And overview tiles should be displayed on the map
    And no broken tile image should remain on the map

  @tiles @dynamic @pan
  Scenario: Panning the map requests the tiles of the new area
    Given the navigation map is open with an overworld item
    And I zoom the map out to level -1
    When I pan the map far to the east
    Then detail tiles east of the first view should be requested

  # Chosen from the overview, the view east of the one seen so far has no
  # detail yet: a pinch that ends in it must load it (the gesture fires no
  # zoom events until it ends)
  @tiles @dynamic @touch
  Scenario: On a phone, pinching into the overview loads the detail tiles of the new view
    Given the navigation map is open with an overworld item
    When I pinch the navigation map to level -3
    And I pinch the navigation map to level -1 on a spot 4000 blocks east of its middle
    Then the navigation map shows the detail tiles of its whole view

  @tiles @dynamic @pan @keyboard
  Scenario: Moving the map with the arrow keys requests the tiles of the new area
    Given the navigation map is open with an overworld item
    When I zoom the navigation map out with the "-" key
    And I press "ArrowRight" 10 times on the navigation map
    Then the navigation map requests detail tiles east of where it looked before
    And the navigation map keeps the keyboard focus

  # The detail tile under the player (512 blocks per tile, e.g. (13, -8) for
  # (7000, -4000)) and the overview tile around it must be requested.
  @tiles @dynamic @follow-mode
  Scenario: The map loads the tiles where the followed player goes
    Given the navigation map is open with an overworld item
    When the tile test player moves to (7000, -4000)
    Then the tiles around the player should be requested at both levels

  @tiles @z-order @race-condition
  Scenario: Detail tiles stay on top when the overview tiles load last
    Given overview tiles are delayed to load after detail
    When I open the navigation map with an overworld item
    And all requested tiles have loaded
    Then the rendered map should show detail tile brightness
