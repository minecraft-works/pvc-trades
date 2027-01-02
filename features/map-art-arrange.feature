Feature: Arranging map art by hand
  As a trusted player who knows how maps hang together
  I want to lay maps out into one larger picture on the website
  So that walls the game mod guessed wrong show as they really are

  In a browser paired with a trusted account, Arrange puts maps together and
  saves the layout through the sync Worker (ADR-049 section 11). A layout
  made by hand owns its maps: the game mod's later reports never undo it.

  Background:
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"

  @map-art @sync
  Scenario: A layout made by hand stays when the game mod reports its maps the other way round
    Given a trusted player's game mod sent "Sunset" and "Chess" from item frames
    And this browser is paired with the trusted player's account
    And the app is open
    When I open the Map Art page
    And I pick "Chess" and "Sunset" to arrange
    And I drag the first map onto the middle of the grid
    And I drag the next map to the right of it
    And I save the picture as "Chess at sunset"
    Then the page shows "Chess at sunset" as one picture of 2 × 1 maps
    When the game mod reports "Sunset" and "Chess" side by side on a wall
    And I open the Map Art page again
    Then the page shows "Chess at sunset" as one picture of 2 × 1 maps
    And the page no longer shows "Wall"
    And "Chess at sunset" is also seen where the game mod saw the wall

  @map-art @error
  Scenario: A save refused for a missing map is told, and the layout is kept
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And this browser is paired with a trusted account
    And the sync Worker refuses map art changes: a map is missing
    And the app is open
    When I open the Map Art page
    And I pick "Chess" and "Sunset" to arrange
    And I drag the first map onto the middle of the grid
    And I drag the next map to the right of it
    And I try to save the picture as "Chess at sunset"
    Then I should see the message "One of these maps is not on the website yet. Add it from the game first."
    And the arrange dialog still holds the picture of 2 × 1 maps, named "Chess at sunset"

  @map-art @error
  Scenario: A save without a connection is told, the layout is kept, and it saves once back
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And this browser is paired with a trusted account
    And the sync Worker cannot be reached
    And the app is open
    When I open the Map Art page
    And I pick "Chess" and "Sunset" to arrange
    And I drag the first map onto the middle of the grid
    And I drag the next map to the right of it
    And I try to save the picture as "Chess at sunset"
    Then I should see the message "Couldn’t save. Check your connection and try again."
    And the arrange dialog still holds the picture of 2 × 1 maps, named "Chess at sunset"
    When the connection is back
    And I save the picture again
    Then the sync Worker saved "Chess at sunset" as 2 × 1 maps
    And the page shows "Chess at sunset" as one picture of 2 × 1 maps

  @map-art @error
  Scenario: Too many changes at once are told
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And this browser is paired with a trusted account
    And the sync Worker refuses map art changes: too many changes
    And the app is open
    When I open the Map Art page
    And I pick "Chess" and "Sunset" to arrange
    And I drag the first map onto the middle of the grid
    And I drag the next map to the right of it
    And I try to save the picture as "Chess at sunset"
    Then I should see the message "Too many changes at once. Wait a minute and try again."

  @map-art @error
  Scenario: Removing a larger picture without the right to is told, and it stays
    Given players saw "Sunset" twice side by side on a wall, the right one upside down, and "Chess" on its own
    And this browser is paired with a trusted account
    And the sync Worker refuses map art changes: not trusted
    And the app is open
    When I open the Map Art page
    And I remove "Wall" from the website
    Then I should see the message "Your account may not change the map art on the website (it is not a trusted one)."
    And the page still shows "Wall"

  @map-art
  Scenario: Fix layout starts from the wall as it hangs
    Given players saw "Sunset" twice side by side on a wall, the right one upside down, and "Chess" on its own
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I fix the layout of "Wall"
    Then the arrange dialog starts from its layout of 2 × 1 maps, none waiting

  @map-art @keyboard
  Scenario: Maps are placed, turned and taken out again by keyboard
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I pick "Chess" and "Sunset" to arrange
    And I press Enter on the first waiting map, 2 times
    Then 0 maps wait to be placed, and 2 are placed
    When I press Enter on the second placed map
    Then the second placed map is turned 90°
    When I press Delete on the first placed map
    Then 1 map waits to be placed, and 1 is placed

  @map-art @touch
  Scenario: On a touch screen maps are placed with a tap and a finger, and saved
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I pick "Chess" and "Sunset" to arrange
    And I tap the first waiting map onto the grid
    And I drag the next map with a finger to the right of it
    And I tap Save, naming the picture "Chess at sunset"
    Then the sync Worker saved "Chess at sunset" as 2 × 1 maps

  # The Arrange bar sticks to the window's bottom, and rests a gutter above it
  # at the page's end: a toast stands above it either way (ADR-060 section 7)
  @map-art @toast
  Scenario: A toast stands above the Arrange bar, stuck or at rest at the page's end
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn Arrange on in a window 420 pixels tall
    And I scroll the page to its end
    And a toast shows
    Then the toast stands above the Arrange bar
    When I scroll the page to its top
    Then the toast stands above the Arrange bar

  @map-art
  Scenario: Saving an arranged picture keeps my place and shows the saved picture
    Given players sent 150 pictures, "Sunset" among them
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange
    And I scroll halfway down the Map Art page
    And I pick two visible pictures to arrange
    And I drag the first map onto the middle of the grid
    And I drag the next map to the right of it
    And I save the picture as "Mid-gallery wall"
    Then the page shows "Mid-gallery wall" as one picture of 2 × 1 maps
    And "Mid-gallery wall" is visible in the window, clear of the bars
    And the page stayed near where I was

  @map-art
  Scenario: Saving an arranged picture that moves in the order shows the saved picture in view
    Given players sent 150 pictures, "Sunset" among them
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I sort the map art by "Size"
    And I turn on Arrange
    And I scroll halfway down the Map Art page
    And I pick two visible pictures to arrange
    And I drag the first map onto the middle of the grid
    And I drag the next map to the right of it
    And I save the picture as "Big wall"
    Then the page shows "Big wall" as one picture of 2 × 1 maps
    And "Big wall" is visible in the window, clear of the bars

  @map-art
  Scenario: Merging a larger picture with a single map in Placed keeps the merged picture in Placed
    Given players saw a wall of 1 × 2 maps and a single map "Extra" hanging in item frames
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I show only the map art placed in the world
    And I turn on Arrange
    And I pick "Wall"
    And I pick "Extra"
    And I open Arrange for the picked maps
    And I press Enter on the first waiting map, 1 times
    And I save the picture as "Merged wall"
    Then the page shows "Merged wall" as one picture of 2 × 3 maps
    And "Merged wall" is visible in the window, clear of the bars
    And the page no longer shows "Wall"
    And the page no longer shows "Extra"

  @map-art
  Scenario: Taking a map out of a larger picture and saving splits it back out on its own
    Given players saw a wall of 3 × 1 maps, "Left", "Middle" and "Right", hanging in item frames
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I show only the map art placed in the world
    And I fix the layout of "Wall"
    And I press Delete on the third placed map
    And I save the picture as "Shorter wall"
    Then the sync Worker saved "Shorter wall" as 2 × 1 maps
    And the sync Worker removed it
    And the page shows "Shorter wall" as one picture of 2 × 1 maps
    And "Shorter wall" is visible in the window, clear of the bars
    And the page shows "Right" on its own
    And the page no longer shows "Wall"

  @map-art
  Scenario: Merging two larger pictures replaces both with one combined picture in Placed
    Given players saw two 1 × 2 walls, "Left half" and "Right half", hanging in item frames
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I show only the map art placed in the world
    And I turn on Arrange
    And I pick "Left half"
    And I pick "Right half"
    And I open Arrange for the picked maps
    And I press Enter on the first waiting map, 4 times
    And I save the picture as "Full wall"
    Then the page shows "Full wall" as one picture of 4 × 4 maps
    And "Full wall" is visible in the window, clear of the bars
    And the page no longer shows "Left half"
    And the page no longer shows "Right half"

  @map-art
  Scenario: Cancelling Arrange halfway down a gallery keeps my place
    Given players sent 150 pictures, "Sunset" among them
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange
    And I scroll halfway down the Map Art page
    And I pick two visible pictures to arrange
    And I cancel the arrange dialog
    Then the page stayed near where I was