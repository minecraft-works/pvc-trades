Feature: Double map view and world-dependent max zoom-out
  As a player comparing Overworld and Nether locations
  I want to view Overworld and Nether side by side in Double view
  And zoom out according to each world's configured size

  @map @double-view
  Scenario: Double view shows Overworld and Nether side by side with their shops and players
    Given the app is loaded with mock shop data
    And there is a player "OverworldAlice" in the overworld at (100, 200)
    And there is a player "NetherBob" in the nether at (-50, -50)
    When I open the results map with the players online
    And I choose "Double" for the map view mode
    Then the map should show both Overworld and Nether panes side by side
    And the results map offers no other world
    And the Overworld pane should show player marker for "OverworldAlice"
    And the Nether pane should show player marker for "NetherBob"
    When I choose "Single" for the map view mode
    Then the Nether pane should be hidden
    And the results map offers the "Nether"

  @map @double-view
  Scenario: Hovering and right-clicking each pane in Double view uses that pane's world
    Given the app is loaded with mock shop data
    When I open the results map
    And I choose "Double" for the map view mode
    And I close the map layers menu
    And I zoom the Overworld pane
    And I hover over the center of the Overworld pane
    Then the map bottom coords should show both Overworld and Nether coordinates
    And the Nether pane should show the shadow cursor
    When I hover over the center of the Nether pane
    Then the map bottom coords should show both Overworld and Nether coordinates
    And the Overworld pane should show the shadow cursor
    When I right-click the center of the Nether pane
    Then the context menu should be visible
    And the context menu should offer "Copy Overworld location"
    And the context menu should offer "Copy Nether location"
    When I choose "Copy Overworld location" from the context menu
    Then the clipboard should hold 2D map coordinates

  @map @double-view
  Scenario: Selecting a shop in the Nether pane shows its details and clears Overworld selection
    Given the app is loaded with mock shop data
    When I open the results map
    And I choose "Double" for the map view mode
    And I close the map layers menu
    And I click the first shop dot in the Overworld pane
    Then the Overworld pane should have a selected shop pin
    When I click the first shop dot in the Nether pane
    Then the Nether pane should have a selected shop pin
    And the Overworld pane should have no selected shop pin
    And the map coordinates should start with "Nether: "

  @map @double-view @fullscreen @keyboard
  Scenario: Fullscreen expands both panes in Double view and Escape exits fullscreen
    Given the app is loaded with mock shop data
    When I open the results map
    And I choose "Double" for the map view mode
    And I close the map layers menu
    And I click the map fullscreen toggle
    Then both map panes should fill the entire viewport
    When I press "Escape"
    Then the map should not fill the entire viewport
    And the map should show both Overworld and Nether panes side by side

  @map @double-view @touch
  Scenario: On a phone Double view stacks the panes vertically and tapping Nether shows Nether coords
    Given the screen is a phone's, 390 pixels wide
    And the app is loaded with mock shop data
    When I tap the "Map" tab
    And I choose "Double" for the map view mode
    And I close the map layers menu
    Then the map should stack Overworld and Nether panes vertically
    When I tap the center of the Nether pane
    Then the map bottom coords should show both Overworld and Nether coordinates

  @map @zoom
  Scenario: Overworld allows zooming out further than the Nether based on configured world span
    Given the app is loaded with mock shop data
    When I open the results map
    Then the Overworld minZoom should be lower than the Nether minZoom

  @map @zoom @error
  Scenario: A config without worldMaxSpan falls back to default per-world zoom limits
    Given the config omits worldMaxSpan
    And the app is loaded with mock shop data
    When I open the results map
    Then the Overworld minZoom should be lower than the Nether minZoom

  @map @double-view
  Scenario: Panning far away prunes off-screen detail tiles while keeping Double view synced
    Given the app is loaded with mock shop data
    When I open the results map
    And I choose "Double" for the map view mode
    And I close the map layers menu
    And I zoom the Overworld pane to detail level and pan far away
    Then the Overworld pane should have pruned its earlier detail tiles
    And the Nether pane should still be visible
