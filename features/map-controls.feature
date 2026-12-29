Feature: Map players, fullscreen, coordinates and context menu
  As a player using the map
  I want clean controls, always-visible player labels with look-at direction, fullscreen mode,
  live cursor coordinates and contextual right-click copy actions
  So that I can inspect locations and share coordinates effortlessly

  @map @players
  Scenario: Clicking a trade row opens the Map view keeping the active Players layer
    Given the app is loaded with mock shop data
    And there is a player "OverworldAlice" in the overworld at (100, 200)
    When I open a trade row on the map with players online
    Then the map should show player marker for "OverworldAlice"

  @map @players @collectables
  Scenario: Clicking a collectable place opens the Map view keeping the active Players layer
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds
    And the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And there is a player "OverworldAlice" in the overworld at (100, 200)
    And the app is open
    When I open the Collectables view
    And I open "Nerchius Poop" on the map with players online
    Then the map should show player marker for "OverworldAlice"

  @map @players @map-art
  Scenario: Clicking a map art place opens the Map view keeping the active Players layer
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"
    And players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And there is a player "OverworldAlice" in the overworld at (100, 200)
    And the app is open
    When I choose the "Art" tab
    And I open the art "Chess" on the map with players online
    Then the map should show player marker for "OverworldAlice"

  @map @players
  Scenario: Normal Map view with Players checked shows always-visible labels and look-at beams
    Given the app is loaded with mock shop data
    And there is a player "Alice" in the overworld at (50, 50) facing yaw 90
    When I search for "diamond" in the want field
    And I open the results map with the players online
    Then the map should show player marker for "Alice"
    And the player label for "Alice" should be visible without hovering
    And the player "Alice" should show a look-at beam rotated to 270 degrees
    When I turn the "Players" layer off
    Then the map should show no player markers
    When I turn the "Players" layer on
    Then the map should show player marker for "Alice"
    And the player label for "Alice" should be visible without hovering

  @map @fullscreen
  Scenario: The map has a fullscreen toggle that fills the entire viewport
    Given the app is loaded with mock shop data
    When I open the results map
    Then the map should not fill the entire viewport
    When I click the map fullscreen toggle
    Then the map should fill the entire viewport
    And the map fullscreen toggle should be pressed
    When I click the map fullscreen toggle
    Then the map should not fill the entire viewport
    And the map fullscreen toggle should not be pressed

  @map @fullscreen @keyboard
  Scenario: Pressing Escape exits map fullscreen without leaving the Map view
    Given the app is loaded with mock shop data
    When I open the results map
    And I click the map fullscreen toggle
    Then the map should fill the entire viewport
    When I press "Escape"
    Then the map should not fill the entire viewport
    And the Map view still shows

  @map @fullscreen @touch
  Scenario: On a phone the fullscreen toggle is at least 44px tall and fills the screen
    Given the screen is a phone's, 390 pixels wide
    And the app is loaded with mock shop data
    When I tap the "Map" tab
    Then the map fullscreen toggle should be at least 44 pixels tall
    When I tap the map fullscreen toggle
    Then the map should fill the entire viewport

  @map @labels
  Scenario: Summary labels for all results and world counts are not shown on the Map view
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"
    And players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I choose the "Map" tab
    And I show the "Art" layer on the map as "All"
    Then the map summary title should be hidden
    And the map bottom coords should be hidden

  @map @coords
  Scenario: Hovering the map shows live mouse coordinates at the bottom
    Given the app is loaded with mock shop data
    When I open the results map
    Then the map bottom coords should be hidden
    When I hover over the center of the map
    Then the map bottom coords should show coordinates for "Overworld"
    When I move the mouse off the map
    Then the map bottom coords should be hidden

  @map @coords @touch
  Scenario: On a phone tapping the map ground shows that spot's coordinates at the bottom
    Given the screen is a phone's, 390 pixels wide
    And the app is loaded with mock shop data
    When I tap the "Map" tab
    Then the map bottom coords should be hidden
    When I tap the center of the map
    Then the map bottom coords should show coordinates for "Overworld"

  @map @context-menu
  Scenario: Right-clicking empty map ground copies Overworld or Nether location
    Given the app is loaded with mock shop data
    When I open the results map
    And I right-click the center of the map
    Then the context menu should be visible
    And the context menu should offer "Copy Overworld location"
    And the context menu should offer "Copy Nether location"
    When I choose "Copy Nether location" from the context menu
    Then the clipboard should hold 2D map coordinates

  @map @context-menu
  Scenario: Right-clicking a shop dot shows its trades and copies the shop location, chat message, or advert
    Given the app is loaded with mock shop data
    When I search for "diamond" in the want field
    And I open the results map
    And I right-click the shop "Enchanted Items Shop" on the map
    Then the context menu should be visible
    And the context menu should show the shop "Enchanted Items Shop" by "EnchantOwner"
    And the context menu should offer "Copy shop location"
    And the context menu should offer "Copy chat message"
    And the context menu should offer "Copy advertisement"
    When I choose "Copy shop location" from the context menu
    Then the clipboard should hold 3D coordinates

  @map @context-menu @map-art
  Scenario: Right-clicking placed map art copies the art location or art details
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"
    And players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I choose the "Map" tab
    And I show the "Art" layer on the map as "Placed"
    And I show all on the map
    And I right-click the placed "Chess" on the map
    Then the context menu should be visible
    And the context menu should show a preview of the art "Chess"
    And the context menu should offer "Copy art location"
    And the context menu should offer "Copy art"
    When I choose "Copy art" from the map context menu
    Then the clipboard should contain "Chess at "

  @map @context-menu @collectables
  Scenario: Right-clicking a placed collectable copies the collectable location or collectable details
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds
    And the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I choose the "Map" tab
    And I show the "Collectables" layer on the map as "Placed"
    And I show all on the map
    And I right-click the placed "Nerchius Poop" on the map
    Then the context menu should be visible
    And the context menu should offer "Copy collectable location"
    And the context menu should offer "Copy collectable"
    When I choose "Copy collectable" from the map context menu
    Then the clipboard should contain "Nerchius Poop at "

  @map @context-menu @players
  Scenario: Right-clicking a player marker copies the player location or player details
    Given the app is loaded with mock shop data
    And there is a player "Alice" in the overworld at (80, 80)
    When I search for "diamond" in the want field
    And I open the results map with the players online
    And I right-click the player "Alice" on the map
    Then the context menu should be visible
    And the context menu should offer "Copy player location"
    And the context menu should offer "Copy player"
    When I choose "Copy player" from the map context menu
    Then the clipboard should contain "Alice at "

  @map @context-menu @keyboard
  Scenario: Escape closes the map context menu without leaving the Map view
    Given the app is loaded with mock shop data
    When I open the results map
    And I right-click the center of the map
    Then the context menu should be visible
    When I press "Escape"
    Then the context menu should be closed
    And the Map view still shows

  @map @context-menu @touch
  Scenario: On a phone long-pressing a shop dot opens the map context menu
    Given the screen is a phone's, 390 pixels wide
    And the app is loaded with mock shop data
    When I search for "diamond" in the want field
    And I tap the "Map" tab
    And I long-press the first shop dot on the map
    Then the context menu should be visible
    And the context menu should offer "Copy shop location"

  @map @context-menu @touch
  Scenario: On a phone tapping a shop keeps its tooltip visible and long-pressing slightly off it still opens its context menu
    Given the screen is a phone's, 390 pixels wide
    And the app is loaded with mock shop data
    When I search for "diamond" in the want field
    And I tap the "Map" tab
    And I tap the first shop dot on the map
    Then the selected item's tooltip should stay visible on the map
    When I long-press slightly off the selected shop on the map
    Then the context menu should be visible
    And the context menu should offer "Copy shop location"

  @map @context-menu @touch
  Scenario: On a phone multi-touch pinch-holding the map does not open the context menu
    Given the screen is a phone's, 390 pixels wide
    And the app is loaded with mock shop data
    When I tap the "Map" tab
    And I multi-touch hold the center of the map
    Then the context menu should be closed

  @map @context-menu @error
  Scenario: When the browser refuses to copy, the map context menu opens the copy dialog
    Given the app is loaded with mock shop data
    And the browser refuses to copy
    When I open the results map
    And I right-click the center of the map
    And I choose "Copy Overworld location" from the context menu
    Then the context menu should be closed
    And the copy dialog should show 2D map coordinates, selected

  @map @layers
  Scenario: Single and Double view modes are selectable in Layers and the world toggle only shows in Single view
    Given the app is loaded with mock shop data
    When I open the results map
    Then the results map offers the "Nether"
    When I choose "Double" for the map view mode
    Then the map view mode should be "Double"
    And the results map offers no other world
    When I choose "Single" for the map view mode
    Then the map view mode should be "Single"
    And the results map offers the "Nether"
