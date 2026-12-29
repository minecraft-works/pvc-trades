Feature: Shop Map Player Markers
  As a player viewing the Map view
  I want to see other players in the same world on the map
  So that I can coordinate with nearby players

  # Players are shown on the normal Map view when the Players layer is checked,
  # with their labels always visible. Modal maps opened for a single trade,
  # collectable, art or route stop do not show players.

  Background:
    Given the app is loaded with mock shop data
    And there are players in both worlds

  @shop-map @players
  Scenario: Overworld map shows only overworld players
    Given there is a player "OverworldAlice" in the overworld at (100, 200)
    And there is a player "NetherBob" in the nether at (-50, -50)
    When I open the results map with the players online
    Then the map should show player marker for "OverworldAlice"
    And the map should not show player marker for "NetherBob"

  @shop-map @players
  Scenario: Nether map shows only nether players
    Given there is a player "OverworldAlice" in the overworld at (100, 200)
    And there is a player "NetherBob" in the nether at (-50, -50)
    When I open the results map with the players online
    And I switch the results map to "Nether"
    Then the map should show player marker for "NetherBob"
    And the map should not show player marker for "OverworldAlice"

  @shop-map @players
  Scenario: Map shows multiple players in same world
    Given there is a player "Alice" in the overworld at (100, 200)
    And there is a player "Bob" in the overworld at (150, 250)
    And there is a player "Charlie" in the overworld at (50, 100)
    When I open the results map with the players online
    Then the map should show player markers for "Alice", "Bob", and "Charlie"

  @shop-map @players
  Scenario: Empty nether shows no player markers
    Given there is a player "OverworldAlice" in the overworld at (100, 200)
    And there are no players in the nether
    When I open the results map with the players online
    And I switch the results map to "Nether"
    Then the map should show no player markers

  @shop-map @players @edge-markers
  Scenario: Off-screen players show edge markers
    Given there is a player "FarAwayPlayer" in the overworld at (5000, 5000)
    When I open the results map with the players online
    Then there should be an edge marker pointing toward "FarAwayPlayer"
    And the edge marker of "FarAwayPlayer" is a faint grey

  @shop-map @players @edge-markers
  Scenario: Clicking an off-screen player flies the map to them
    Given there is a player "FarAwayPlayer" in the overworld at (5000, 5000)
    When I open the results map with the players online
    And I click the edge marker of "FarAwayPlayer"
    Then "FarAwayPlayer" should be on the map instead of on its edge
    And the map dialog should remain open
    And the map should show the player "FarAwayPlayer"
    When I right-click the player "FarAwayPlayer" on the map
    Then the context menu should be visible
    And there should be no trades button in the context menu

  @shop-map @players @selection
  Scenario: Clicking a player who owns shops selects them instead of the shop, and right-clicking lists their trades
    Given there is a player "FarOwner" in the overworld at (5000, 5000)
    When I open the results map with the players online
    And I click the edge marker of "FarOwner"
    Then the map should show the player "FarOwner"
    And the selected shop circle should be hidden
    When I right-click the player "FarOwner" on the map
    And I click the map's "1 trade" button
    Then the shop filter should show "FarOwner"
    And 1 trade should be displayed

  @shop-map @players @selection
  Scenario: Opening a route stop's shop on the map keeps the active Players layer
    Given there is a player "Alice" standing at the first overworld shop
    When I show the first overworld shop of my route on the map
    Then the map should show player marker for "Alice"
