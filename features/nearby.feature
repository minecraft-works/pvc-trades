Feature: Nearby shops
  As a player standing somewhere on the server
  I want to list only the shops near me, or near spawn, and see how far each one is from me
  So that I can buy what is close by without crossing the map

  # Nearby measures from spawn, or from the player named for live navigation,
  # whose position comes from the live player stream (ADR-041, ADR-027)

  @nearby
  Scenario: Without a player name, Nearby measures from spawn
    Given the app is loaded with mock shop data
    When I pick "500 blocks" under Nearby in the Buying menu
    Then the Nearby pill reads "within 500 of spawn"
    And 4 trades should be displayed
    And the address should contain "near=spawn-500"

  @nearby
  Scenario: Nearby measures from my live position, and so does the Dist column
    Given my player name is "TestPlayer"
    And the live stream sends "TestPlayer" in the overworld at (800, 400)
    And the app is opened at "?near=me-250" with mock shop data
    Then the Nearby pill reads "within 250 of me"
    And 2 trades should be displayed
    And the "Iron Ingot" trade is 0 blocks away
    And the Dist column measures from "TestPlayer (live)"

  @nearby
  Scenario: When I am not online, Nearby measures from spawn and says so
    Given my player name is "TestPlayer"
    And the live stream sends only other players
    And the app is opened at "?near=me-250" with mock shop data
    Then the Nearby pill reads "within 250 of spawn"
    And the Nearby pill explains "TestPlayer is not online"
    And 3 trades should be displayed

  @nearby
  Scenario: The player name can be typed in the Nearby menu
    Given the live stream sends "TestPlayer" in the overworld at (800, 400)
    And the app is loaded with mock shop data
    When I type "TestPlayer" in the Nearby menu and pick "Me: TestPlayer"
    Then the Nearby pill reads "within 1k of me"
    And 6 trades should be displayed
    And the Route tab's player name is "TestPlayer"

  @nearby
  Scenario: Removing the Nearby pill lists every shop again
    Given the app is opened at "?near=spawn-250" with mock shop data
    Then 3 trades should be displayed
    When I remove the Nearby pill
    Then 7 trades should be displayed
    And the address should not contain "near="
